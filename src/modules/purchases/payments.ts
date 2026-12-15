/**
 * Supplier payments (PRD AP-3, AP-4, AP-5, AP-6, TAX-4, TAX-5).
 *
 * One payment can settle several bills of one supplier, and can also pay an advance.
 * For a local supplier, VAT (VDS) and income tax (TDS) are withheld and become payable
 * to the treasury; posting issues the Mushak 6.6 certificate:
 *   Dr 2100 Accounts payable   amount settled, per bill            supplier, project
 *   Dr 1310 / 1320             advance or LC margin paid ahead     supplier
 *   Cr Cash / bank / wallet    money paid
 *   Cr 2220 VDS payable        VAT withheld
 *   Cr 2230 TDS payable        income tax withheld
 * A foreign bill is settled in its currency: the payable is cleared at the bill's rate and the
 * money paid at today's rate; the difference posts to 6910 exchange loss or 4910 gain.
 * Paying from an advance or LC margin account instead of cash sets the advance off (a journal).
 *
 * The payment is a voucher, so the approval rule applies: payments above the limit wait for
 * an Admin who did not enter them.
 */
import { fromDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can, canPostVoucher } from "../../lib/permissions.ts";
import { foreignSettlement, suggestWithholding } from "../../lib/withholding.ts";
import { hasCheque, recordChequeInTx, type ChequeDetails } from "../banking/cheques.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import { SYSTEM_ACCOUNT_CODES, systemAccounts, type SystemAccount } from "../ledger/system-accounts.ts";
import type { Actor, Db, Tx, VoucherLineInput } from "../ledger/types.ts";
import { createDraftVoucherInTx, postVoucherInTx } from "../ledger/vouchers.ts";
import { rateInEffect } from "../setup/tax-rates.ts";
import { openBills } from "./payables.ts";

export type PaymentAllocationInput = {
  billId: string;
  /** Amount of the bill settled, in the bill's currency, including any tax withheld. */
  amount: string;
  /** VAT and income tax withheld; left out, they are worked out from the supplier's rates. */
  vds?: string | null;
  tds?: string | null;
};

export type SupplierPaymentInput = {
  companyId: string;
  supplierId: string;
  date: string;
  /** Cash, bank or wallet account; or an advance / LC margin account to set an advance off. */
  paidFromAccountId: string;
  /** Taka per unit of a foreign supplier's currency on the payment date. */
  fxRate?: string | null;
  reference?: string | null;
  narration?: string | null;
  allocations: PaymentAllocationInput[];
  /** BDT paid ahead of a bill, kept as an advance. */
  advance?: string | null;
  /** Where the advance goes: 1310 Advances to suppliers (default) or 1320 LC margin. */
  advanceAccountId?: string | null;
  /** Bank, TT or wallet charge paid on top (PRD BNK-5); booked to 6600. */
  charges?: string | null;
  /** When we pay by cheque: it goes into the cheque register (PRD BNK-2). */
  cheque?: ChequeDetails | null;
};

const ADVANCE_CODES: readonly string[] = [SYSTEM_ACCOUNT_CODES.supplierAdvances, SYSTEM_ACCOUNT_CODES.lcMargin];

function amount(value: string | null | undefined, label: string): bigint {
  const text = value?.trim() ?? "";
  if (text === "") return 0n;
  let paisa: bigint;
  try {
    paisa = toPaisa(text);
  } catch {
    throw new LedgerError("INVALID_INPUT", `${label} is not a valid amount.`);
  }
  if (paisa < 0n) throw new LedgerError("INVALID_INPUT", `${label} cannot be negative.`);
  return paisa;
}

/** The supplier's VDS and TDS rates in effect on a date, as percent strings (or null). */
export async function supplierWithholdingRates(db: Db | Tx, companyId: string, supplier: { vdsRateCode: string | null; tdsRateCode: string | null; isForeign: boolean }, date: string) {
  if (supplier.isForeign) return { vds: null, tds: null };
  const [vds, tds] = await Promise.all([
    supplier.vdsRateCode ? rateInEffect(db, companyId, supplier.vdsRateCode, date) : null,
    supplier.tdsRateCode ? rateInEffect(db, companyId, supplier.tdsRateCode, date) : null,
  ]);
  return { vds: vds?.rate.toString() ?? null, tds: tds?.rate.toString() ?? null };
}

export async function paySupplier(
  db: Db,
  input: SupplierPaymentInput,
  actor: Actor,
): Promise<{ voucherId: string; status: "POSTED" | "SUBMITTED"; number: string | null; message: string }> {
  if (!can(actor.roles, "documents.draft")) throw new LedgerError("NOT_ALLOWED", "Your role cannot record payments.");

  return db.$transaction(async (tx) => {
    const supplier = await tx.party.findFirst({ where: { id: input.supplierId, companyId: input.companyId, isSupplier: true } });
    if (!supplier) throw new LedgerError("INVALID_INPUT", "Choose the supplier.");

    const paidFrom = await tx.account.findFirst({ where: { id: input.paidFromAccountId, companyId: input.companyId } });
    const isMoney = Boolean(paidFrom && (paidFrom.isCash || paidFrom.isBank || paidFrom.isMobileWallet));
    const isSetOff = Boolean(paidFrom && ADVANCE_CODES.includes(paidFrom.code));
    if (!paidFrom || (!isMoney && !isSetOff) || paidFrom.isGroup || !paidFrom.active) {
      throw new LedgerError("INVALID_INPUT", "Choose the cash, bank or wallet account it is paid from, or the advance being set off.");
    }

    const foreign = supplier.currency !== "BDT";
    let paymentRate = "1";
    if (foreign && input.allocations.length > 0) {
      paymentRate = input.fxRate?.trim() ?? "";
      if (!paymentRate || !(Number(paymentRate) > 0)) {
        throw new LedgerError("INVALID_INPUT", `Enter today's exchange rate: Taka per ${supplier.currency}.`);
      }
    }

    // Bills being settled, with what is still open on each.
    const ids = input.allocations.map((a) => a.billId);
    if (new Set(ids).size !== ids.length) throw new LedgerError("INVALID_INPUT", "Each bill can appear only once.");
    const open = new Map((await openBills(tx, input.companyId, supplier.id)).map((bill) => [bill.id, bill]));
    const rates = await supplierWithholdingRates(tx, input.companyId, supplier, input.date);

    const settled = input.allocations.map((allocation) => {
      const bill = open.get(allocation.billId);
      if (!bill) throw new LedgerError("INVALID_INPUT", "One of the bills is not an open posted bill of this supplier.");
      const label = bill.number;
      const value = amount(allocation.amount, `${label}: amount`);
      if (value === 0n) throw new LedgerError("INVALID_INPUT", `${label}: enter the amount paid, or leave the bill out.`);

      if (foreign) {
        if (value > toPaisa(bill.foreignLeft as string)) {
          throw new LedgerError("INVALID_INPUT", `${label} has only ${bill.currency} ${bill.foreignLeft} left to pay.`);
        }
        if (amount(allocation.vds, "VDS") > 0n || amount(allocation.tds, "TDS") > 0n) {
          throw new LedgerError("INVALID_INPUT", `${label}: VAT and income tax are not withheld here from a foreign supplier.`);
        }
        const fx = foreignSettlement({
          foreignAmount: fromPaisa(value),
          foreignLeft: bill.foreignLeft as string,
          bdtLeft: bill.bdtLeft,
          billRate: bill.fxRate,
          paymentRate,
        });
        return { bill, cleared: toPaisa(fx.cleared), foreignAmount: value, paid: toPaisa(fx.paid), vds: 0n, tds: 0n };
      }

      if (value > toPaisa(bill.bdtLeft)) throw new LedgerError("INVALID_INPUT", `${label} has only ${bill.bdtLeft} left to pay.`);
      const suggested = suggestWithholding(fromPaisa(value), rates.vds, rates.tds);
      const vds = allocation.vds === undefined || allocation.vds === null ? toPaisa(suggested.vds) : amount(allocation.vds, `${label}: VDS`);
      const tds = allocation.tds === undefined || allocation.tds === null ? toPaisa(suggested.tds) : amount(allocation.tds, `${label}: TDS`);
      if (vds + tds > value) throw new LedgerError("INVALID_INPUT", `${label}: tax withheld cannot be more than the amount settled.`);
      return { bill, cleared: value, foreignAmount: null, paid: value - vds - tds, vds, tds };
    });

    const advance = amount(input.advance, "Advance");
    if (advance > 0n && isSetOff) throw new LedgerError("INVALID_INPUT", "An advance cannot be paid out of another advance.");
    if (settled.length === 0 && advance === 0n) {
      throw new LedgerError("INVALID_INPUT", "Choose the bills being paid, or enter an advance.");
    }
    let advanceAccountId: string | null = null;
    if (advance > 0n) {
      const advanceAccount = input.advanceAccountId
        ? await tx.account.findFirst({ where: { id: input.advanceAccountId, companyId: input.companyId } })
        : await tx.account.findFirst({ where: { companyId: input.companyId, code: SYSTEM_ACCOUNT_CODES.supplierAdvances } });
      if (!advanceAccount || !ADVANCE_CODES.includes(advanceAccount.code) || !advanceAccount.active) {
        throw new LedgerError("INVALID_INPUT", "Keep the advance in 1310 Advances to suppliers or 1320 LC margin.");
      }
      advanceAccountId = advanceAccount.id;
    }

    const charges = amount(input.charges, "Bank or wallet charge");
    if (charges > 0n && !isMoney) throw new LedgerError("INVALID_INPUT", "A set-off from an advance has no bank charge.");
    const totalPaid = settled.reduce((sum, s) => sum + s.paid, 0n) + advance + charges;
    const vds = settled.reduce((sum, s) => sum + s.vds, 0n);
    const tds = settled.reduce((sum, s) => sum + s.tds, 0n);
    const difference = settled.reduce((sum, s) => sum + s.paid - s.cleared, 0n) + settled.reduce((sum, s) => sum + s.vds + s.tds, 0n);
    // difference = money paid + tax withheld − payable cleared; for a local bill it is zero.

    const keys: SystemAccount[] = ["payable"];
    if (vds > 0n) keys.push("vdsPayable");
    if (tds > 0n) keys.push("tdsPayable");
    if (difference > 0n) keys.push("fxLoss");
    if (difference < 0n) keys.push("fxGain");
    if (charges > 0n) keys.push("bankCharges");
    const accounts = await systemAccounts(tx, input.companyId, keys, "supplier payments");

    const party = supplier.id;
    const lines: VoucherLineInput[] = settled.map((s) => ({
      accountId: accounts.payable,
      debit: fromPaisa(s.cleared),
      partyId: party,
      projectId: s.bill.projectId,
      narration: s.bill.supplierInvoiceNo ? `${s.bill.number} (${s.bill.supplierInvoiceNo})` : s.bill.number,
      ...(foreign ? { currency: supplier.currency, fxRate: s.bill.fxRate, foreignAmount: fromPaisa(s.foreignAmount as bigint) } : {}),
    }));
    if (advanceAccountId) lines.push({ accountId: advanceAccountId, debit: fromPaisa(advance), partyId: party, narration: "Paid in advance" });
    if (difference > 0n) lines.push({ accountId: accounts.fxLoss, debit: fromPaisa(difference), narration: "Exchange loss on payment" });
    if (charges > 0n) lines.push({ accountId: accounts.bankCharges, debit: fromPaisa(charges), narration: `${paidFrom.name} charge` });
    if (totalPaid > 0n) lines.push({ accountId: paidFrom.id, credit: fromPaisa(totalPaid), partyId: party });
    if (vds > 0n) lines.push({ accountId: accounts.vdsPayable, credit: fromPaisa(vds), partyId: party, narration: "VAT deducted at source" });
    if (tds > 0n) lines.push({ accountId: accounts.tdsPayable, credit: fromPaisa(tds), partyId: party, narration: "Income tax deducted at source" });
    if (difference < 0n) lines.push({ accountId: accounts.fxGain, credit: fromPaisa(-difference), narration: "Exchange gain on payment" });

    const numbers = settled.map((s) => s.bill.number).join(", ");
    const type = isMoney ? "PAYMENT" : "JOURNAL";
    const draft = await createDraftVoucherInTx(
      tx,
      {
        companyId: input.companyId,
        type,
        date: input.date,
        narration:
          input.narration?.trim() ||
          (isSetOff
            ? `${paidFrom.name} of ${supplier.name} set off against ${numbers}`
            : `Paid to ${supplier.name}${numbers ? ` for ${numbers}` : ""}${advance > 0n ? `${numbers ? " and" : ""} in advance` : ""}`),
        reference: input.reference,
        lines,
      },
      actor,
    );

    if (settled.length) {
      await tx.allocation.createMany({
        data: settled.map((s) => ({
          companyId: input.companyId,
          voucherId: draft.id,
          billId: s.bill.id,
          amount: fromPaisa(s.cleared),
          foreignAmount: s.foreignAmount === null ? null : fromPaisa(s.foreignAmount),
          vdsAmount: fromPaisa(s.vds),
          incomeTaxAmount: fromPaisa(s.tds),
        })),
      });
    }

    if (hasCheque(input.cheque)) {
      if (!paidFrom.isBank) throw new LedgerError("INVALID_INPUT", "A cheque is drawn on a bank account: choose the bank it is paid from.");
      await recordChequeInTx(
        tx,
        {
          companyId: input.companyId,
          direction: "ISSUED",
          chequeNo: input.cheque.number ?? "",
          bankName: input.cheque.bankName?.trim() || paidFrom.name,
          chequeDate: input.cheque.date?.trim() || input.date,
          amount: fromPaisa(totalPaid),
          partyId: supplier.id,
          bankAccountId: paidFrom.id,
          voucherId: draft.id,
        },
        actor,
      );
    }

    const voucher = await tx.voucher.findUniqueOrThrow({ where: { id: draft.id } });
    const rights = canPostVoucher({
      actorId: actor.id,
      actorRoles: actor.roles,
      createdById: actor.id,
      voucherType: type,
      amount: voucher.totalAmount.toString(),
    });
    if (rights.allowed) {
      const posted = await postVoucherInTx(tx, draft.id, input.companyId, actor);
      return { voucherId: draft.id, status: "POSTED" as const, number: posted.number, message: `Posted as ${posted.number}.` };
    }

    await tx.voucher.update({ where: { id: draft.id }, data: { status: "SUBMITTED", submittedById: actor.id, submittedAt: new Date() } });
    await writeAudit(tx, { companyId: input.companyId, userId: actor.id, action: "SUBMIT", entity: "voucher", entityId: draft.id });
    return { voucherId: draft.id, status: "SUBMITTED" as const, number: null, message: `${rights.reason} It is waiting for approval.` };
  });
}

/** Supplier payments and set-offs: vouchers that settle bills or pay a supplier in advance. */
export async function listSupplierPayments(db: Db, companyId: string) {
  const vouchers = await db.voucher.findMany({
    where: {
      companyId,
      type: { in: ["PAYMENT", "JOURNAL"] },
      status: { in: ["SUBMITTED", "POSTED"] },
      lines: { some: { party: { isSupplier: true } } },
      reversalOfId: null,
    },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 200,
    include: {
      lines: { where: { party: { isSupplier: true } }, take: 1, include: { party: { select: { name: true } } } },
      allocations: { where: { billId: { not: null } }, include: { bill: { select: { number: true } } } },
      vdsCertificate: { select: { id: true, number: true } },
      reversedBy: { select: { number: true } },
    },
  });
  return vouchers.map((voucher) => ({
    id: voucher.id,
    number: voucher.number,
    status: voucher.status,
    date: fromDbDate(voucher.date),
    supplier: voucher.lines[0]?.party?.name ?? "",
    total: voucher.totalAmount.toString(),
    bills: voucher.allocations.map((a) => a.bill?.number).filter(Boolean).join(", "),
    vdsCertificate: voucher.vdsCertificate,
    reversedBy: voucher.reversedBy?.number ?? null,
  }));
}

export async function getVdsCertificate(db: Db, companyId: string, certificateId: string) {
  return db.vdsCertificate.findFirst({
    where: { id: certificateId, companyId },
    include: {
      company: true,
      supplier: true,
      voucher: {
        include: {
          allocations: { where: { billId: { not: null } }, include: { bill: true } },
          reversedBy: { select: { number: true } },
        },
      },
    },
  });
}
