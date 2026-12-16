/**
 * Customer receipts (PRD AR-4, AR-5, TAX-4, TAX-5).
 *
 * One receipt can settle several invoices. Government bodies and limited companies
 * often pay less than the invoice because they withhold VAT (VDS) and income tax (AIT);
 * those amounts settle the invoice too and become tax we can claim:
 *   Dr Cash / bank / wallet        money received
 *   Dr 1420 VDS claimable          VAT withheld (Mushak 6.6 certificate)
 *   Dr 1430 AIT claimable          income tax withheld
 *   Cr 1210 Accounts receivable    amount settled, per invoice
 *   Cr 1220 Retention receivable   retention collected, per invoice (PRD AR-6)
 *   Cr 2110 Customer advances      anything left over, kept for later invoices
 */
import { fromDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can } from "../../lib/permissions.ts";
import { hasCheque, recordChequeInTx, type ChequeDetails } from "../banking/cheques.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import { systemAccounts, type SystemAccount } from "../ledger/system-accounts.ts";
import type { Actor, Db, Tx, VoucherLineInput } from "../ledger/types.ts";
import { createAndPostVoucherInTx } from "../ledger/vouchers.ts";
import { customerBalances, retentionCollectedByInvoice, settledByInvoice } from "./receivables.ts";

export type AllocationInput = {
  invoiceId: string;
  /** How much of the invoice's receivable this settles, including any tax withheld. */
  amount: string;
  /** Retention collected on the invoice, usually after the defect liability period. */
  retention?: string | null;
  vds?: string | null;
  ait?: string | null;
  certificateNo?: string | null;
};

export type ReceiptInput = {
  companyId: string;
  customerId: string;
  date: string;
  depositAccountId: string;
  /** Money the customer paid. */
  amountReceived: string;
  /** Bank or wallet charge taken out of it on the way in (PRD BNK-5); booked to 6600. */
  charges?: string | null;
  /** When the customer paid by cheque: it goes into the cheque register (PRD BNK-2). */
  cheque?: ChequeDetails | null;
  reference?: string | null;
  narration?: string | null;
  allocations: AllocationInput[];
};

function paisa(value: string | null | undefined, label: string): bigint {
  const text = value?.trim() ?? "";
  if (text === "") return 0n;
  let amount: bigint;
  try {
    amount = toPaisa(text);
  } catch {
    throw new LedgerError("INVALID_INPUT", `${label} is not a valid amount.`);
  }
  if (amount < 0n) throw new LedgerError("INVALID_INPUT", `${label} cannot be negative.`);
  return amount;
}

function requirePosting(actor: Actor): void {
  if (!can(actor.roles, "documents.post")) {
    throw new LedgerError("NOT_ALLOWED", "Your role cannot record receipts.");
  }
}

/** Checks the invoices being settled; returns them with how much is still open. */
async function checkAllocations(tx: Tx, companyId: string, customerId: string, allocations: AllocationInput[]) {
  const ids = allocations.map((a) => a.invoiceId);
  if (new Set(ids).size !== ids.length) throw new LedgerError("INVALID_INPUT", "Each invoice can appear only once.");

  const invoices = await tx.invoice.findMany({ where: { id: { in: ids }, companyId } });
  const byId = new Map(invoices.map((invoice) => [invoice.id, invoice]));
  const [settled, retentionCollected] = await Promise.all([
    settledByInvoice(tx, ids),
    retentionCollectedByInvoice(tx, ids),
  ]);

  return allocations.map((allocation) => {
    const invoice = byId.get(allocation.invoiceId);
    if (!invoice || invoice.customerId !== customerId || invoice.status !== "POSTED") {
      throw new LedgerError("INVALID_INPUT", "One of the invoices is not a posted invoice of this customer.");
    }
    const label = invoice.number;
    const amount = paisa(allocation.amount, `${label}: amount`);
    const retention = paisa(allocation.retention, `${label}: retention`);
    const vds = paisa(allocation.vds, `${label}: VDS`);
    const ait = paisa(allocation.ait, `${label}: AIT`);
    if (amount + retention === 0n) {
      throw new LedgerError("INVALID_INPUT", `${label}: enter the amount it settles, or leave it out.`);
    }
    if (vds + ait > amount + retention) {
      throw new LedgerError("INVALID_INPUT", `${label}: tax withheld cannot be more than the amount settled.`);
    }
    const held = toPaisa(invoice.retentionAmount.toString());
    const open = toPaisa(invoice.total.toString()) - held - (settled.get(invoice.id) ?? 0n);
    if (amount > open) {
      throw new LedgerError("INVALID_INPUT", `${label} has only ${fromPaisa(open > 0n ? open : 0n)} left to collect.`);
    }
    const retentionOpen = held - (retentionCollected.get(invoice.id) ?? 0n);
    if (retention > retentionOpen) {
      throw new LedgerError(
        "INVALID_INPUT",
        `${label} has only ${fromPaisa(retentionOpen > 0n ? retentionOpen : 0n)} of retention left to collect.`,
      );
    }
    return {
      invoice,
      amount,
      retention,
      vds,
      ait,
      certificateNo: allocation.certificateNo?.trim() || null,
    };
  });
}

export async function recordReceipt(
  db: Db,
  input: ReceiptInput,
  actor: Actor,
): Promise<{ voucherId: string; number: string; advance: string }> {
  requirePosting(actor);
  const received = paisa(input.amountReceived, "Amount received");
  if (received === 0n) throw new LedgerError("INVALID_INPUT", "Enter the amount of money received.");
  const charges = paisa(input.charges, "Bank or wallet charge");
  if (charges >= received) throw new LedgerError("INVALID_INPUT", "The bank or wallet charge must be less than the money received.");

  return db.$transaction(async (tx) => {
    const customer = await tx.party.findFirst({
      where: { id: input.customerId, companyId: input.companyId, isCustomer: true },
    });
    if (!customer) throw new LedgerError("INVALID_INPUT", "Choose the customer.");

    const deposit = await tx.account.findFirst({ where: { id: input.depositAccountId, companyId: input.companyId } });
    if (!deposit || !(deposit.isCash || deposit.isBank || deposit.isMobileWallet)) {
      throw new LedgerError("INVALID_INPUT", "Choose the cash, bank or wallet account the money went into.");
    }

    const allocations = await checkAllocations(tx, input.companyId, customer.id, input.allocations);
    const settled = allocations.reduce((sum, a) => sum + a.amount + a.retention, 0n);
    const vds = allocations.reduce((sum, a) => sum + a.vds, 0n);
    const ait = allocations.reduce((sum, a) => sum + a.ait, 0n);
    const advance = received + vds + ait - settled;
    if (advance < 0n) {
      throw new LedgerError(
        "INVALID_INPUT",
        `The invoices settle ${fromPaisa(settled)}, but money received plus tax withheld is only ${fromPaisa(received + vds + ait)}.`,
      );
    }

    const keys: SystemAccount[] = ["receivable"];
    if (allocations.some((a) => a.retention > 0n)) keys.push("retention");
    if (vds > 0n) keys.push("vdsClaimable");
    if (ait > 0n) keys.push("aitClaimable");
    if (advance > 0n) keys.push("customerAdvances");
    if (charges > 0n) keys.push("bankCharges");
    const accounts = await systemAccounts(tx, input.companyId, keys, "customer receipts");

    const party = customer.id;
    const lines: VoucherLineInput[] = [{ accountId: deposit.id, debit: fromPaisa(received - charges), partyId: party }];
    if (charges > 0n) {
      lines.push({ accountId: accounts.bankCharges, debit: fromPaisa(charges), narration: `${deposit.name} charge` });
    }
    if (vds > 0n) lines.push({ accountId: accounts.vdsClaimable, debit: fromPaisa(vds), partyId: party, narration: "VAT deducted at source" });
    if (ait > 0n) lines.push({ accountId: accounts.aitClaimable, debit: fromPaisa(ait), partyId: party, narration: "Income tax deducted at source" });
    for (const a of allocations) {
      if (a.amount > 0n) {
        lines.push({
          accountId: accounts.receivable,
          credit: fromPaisa(a.amount),
          partyId: party,
          projectId: a.invoice.projectId,
          narration: a.invoice.number,
        });
      }
      if (a.retention > 0n) {
        lines.push({
          accountId: accounts.retention,
          credit: fromPaisa(a.retention),
          partyId: party,
          projectId: a.invoice.projectId,
          narration: `${a.invoice.number} retention`,
        });
      }
    }
    if (advance > 0n) {
      lines.push({ accountId: accounts.customerAdvances, credit: fromPaisa(advance), partyId: party, narration: "Advance" });
    }

    const settledNumbers = allocations.map((a) => a.invoice.number).join(", ");
    const voucher = await createAndPostVoucherInTx(
      tx,
      {
        companyId: input.companyId,
        type: "RECEIPT",
        date: input.date,
        narration:
          input.narration?.trim() ||
          `Received from ${customer.name}${settledNumbers ? ` for ${settledNumbers}` : " as an advance"}`,
        reference: input.reference,
        lines,
      },
      actor,
    );

    if (allocations.length) {
      await tx.allocation.createMany({
        data: allocations.map((a) => ({
          companyId: input.companyId,
          voucherId: voucher.id,
          invoiceId: a.invoice.id,
          amount: fromPaisa(a.amount),
          retentionAmount: fromPaisa(a.retention),
          vdsAmount: fromPaisa(a.vds),
          incomeTaxAmount: fromPaisa(a.ait),
          certificateNo: a.certificateNo,
        })),
      });
    }

    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "POST",
      entity: "receipt",
      entityId: voucher.id,
      after: { number: voucher.number, received: fromPaisa(received), settled: fromPaisa(settled), advance: fromPaisa(advance) },
    });
    if (hasCheque(input.cheque)) {
      await recordChequeInTx(
        tx,
        {
          companyId: input.companyId,
          direction: "RECEIVED",
          chequeNo: input.cheque.number ?? "",
          bankName: input.cheque.bankName?.trim() || "Not given",
          chequeDate: input.cheque.date?.trim() || input.date,
          amount: fromPaisa(received),
          partyId: customer.id,
          bankAccountId: deposit.isBank ? deposit.id : null,
          voucherId: voucher.id,
        },
        actor,
      );
    }

    return { voucherId: voucher.id, number: voucher.number, advance: fromPaisa(advance) };
  });
}

/** Uses money a customer paid in advance to settle their invoices (PRD AR-4). */
export async function applyAdvance(
  db: Db,
  input: { companyId: string; customerId: string; date: string; allocations: { invoiceId: string; amount: string }[] },
  actor: Actor,
): Promise<{ voucherId: string; number: string }> {
  requirePosting(actor);

  return db.$transaction(async (tx) => {
    const customer = await tx.party.findFirst({
      where: { id: input.customerId, companyId: input.companyId, isCustomer: true },
    });
    if (!customer) throw new LedgerError("INVALID_INPUT", "Choose the customer.");

    const allocations = await checkAllocations(tx, input.companyId, customer.id, input.allocations);
    const total = allocations.reduce((sum, a) => sum + a.amount, 0n);
    if (total === 0n) throw new LedgerError("INVALID_INPUT", "Choose at least one invoice to settle.");

    const available = toPaisa((await customerBalances(tx, input.companyId, customer.id)).advances);
    if (total > available) {
      throw new LedgerError("INVALID_INPUT", `${customer.name} has only ${fromPaisa(available > 0n ? available : 0n)} in advances.`);
    }

    const accounts = await systemAccounts(tx, input.companyId, ["receivable", "customerAdvances"], "advance set-offs");
    const lines: VoucherLineInput[] = [
      { accountId: accounts.customerAdvances, debit: fromPaisa(total), partyId: customer.id, narration: "Advance used" },
      ...allocations.map((a) => ({
        accountId: accounts.receivable,
        credit: fromPaisa(a.amount),
        partyId: customer.id,
        projectId: a.invoice.projectId,
        narration: a.invoice.number,
      })),
    ];

    const voucher = await createAndPostVoucherInTx(
      tx,
      {
        companyId: input.companyId,
        type: "JOURNAL",
        date: input.date,
        narration: `Advance from ${customer.name} set off against ${allocations.map((a) => a.invoice.number).join(", ")}`,
        lines,
      },
      actor,
    );
    await tx.allocation.createMany({
      data: allocations.map((a) => ({
        companyId: input.companyId,
        voucherId: voucher.id,
        invoiceId: a.invoice.id,
        amount: fromPaisa(a.amount),
      })),
    });
    return { voucherId: voucher.id, number: voucher.number };
  });
}

/** Receipts list: posted receipt vouchers with the customer and what they settled. */
export async function listReceipts(db: Db, companyId: string) {
  const vouchers = await db.voucher.findMany({
    where: { companyId, type: "RECEIPT", status: "POSTED" },
    orderBy: [{ date: "desc" }, { postedAt: "desc" }],
    take: 200,
    include: {
      lines: { where: { partyId: { not: null } }, take: 1, include: { party: { select: { name: true } } } },
      allocations: { include: { invoice: { select: { number: true } } } },
      reversedBy: { select: { number: true } },
    },
  });
  return vouchers.map((voucher) => ({
    id: voucher.id,
    number: voucher.number,
    date: fromDbDate(voucher.date),
    customer: voucher.lines[0]?.party?.name ?? "",
    total: voucher.totalAmount.toString(),
    invoices: voucher.allocations.map((a) => a.invoice?.number).filter(Boolean).join(", "),
    reversedBy: voucher.reversedBy?.number ?? null,
  }));
}
