/**
 * Go-live balances that belong to a customer, supplier or employee (PRD COA-4, "opening balances
 * agree with the old books"): unpaid customer invoices, unpaid supplier bills, and advances.
 *
 * Each one posts on the go-live date against 3900 Opening balances clearing:
 *   unpaid invoice   Dr 1210 Receivable (+ Dr 1220 Retention)   Cr 3900
 *   unpaid bill      Dr 3900                                    Cr 2100 Payable
 *   customer advance Dr 3900                                    Cr 2110 Customer advances
 *   supplier advance Dr 1310 Supplier advances                  Cr 3900
 *   staff advance    Dr 1230 Staff advances (employee holds)    Cr 3900   (reversed when owed to them)
 * The account opening balances journal then carries the opposite of the clearing balance, so that
 * 3900 ends at zero once everything from the old books is in.
 *
 * Invoices and bills keep their original date and due date, so aging is right from day one, but stay
 * out of the sales and purchase books and the VAT return: their VAT was in the old books.
 */
import { toDbDate } from "../../lib/dates.ts";
import { divRound, toScaled } from "../../lib/invoice-math.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can } from "../../lib/permissions.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import { SYSTEM_ACCOUNT_CODES, systemAccounts } from "../ledger/system-accounts.ts";
import type { Actor, Db, Tx } from "../ledger/types.ts";
import {
  createAndPostVoucherInTx,
  OPENING_BALANCES_REFERENCE,
  OPENING_DOCUMENT_REFERENCE,
  reverseVoucherInTx,
} from "../ledger/vouchers.ts";

export { OPENING_DOCUMENT_REFERENCE };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const paisa = (value: { toString(): string } | null | undefined) => toPaisa(value?.toString() ?? "0");

function requireOpening(actor: Actor) {
  if (!can(actor.roles, "documents.post")) throw new LedgerError("NOT_ALLOWED", "Only an Accountant or Admin can bring balances over from the old books.");
}

function amount(raw: string | null | undefined, label: string, { allowZero = false, allowNegative = false } = {}): bigint {
  const text = (raw ?? "").trim().replace(/,/g, "");
  if (!text) {
    if (allowZero) return 0n;
    throw new LedgerError("INVALID_INPUT", `Enter ${label}.`);
  }
  let value: bigint;
  try {
    value = toPaisa(text);
  } catch {
    throw new LedgerError("INVALID_INPUT", `Enter ${label} as an amount in Taka.`);
  }
  if (value < 0n && !allowNegative) throw new LedgerError("INVALID_INPUT", `${label[0].toUpperCase()}${label.slice(1)} cannot be negative.`);
  if (value === 0n && !allowZero) throw new LedgerError("INVALID_INPUT", `Enter ${label}.`);
  return value;
}

function dates(input: { goLiveDate: string; date: string; dueDate?: string | null }) {
  if (!ISO.test(input.goLiveDate)) throw new LedgerError("INVALID_INPUT", "Choose the go-live date.");
  if (!ISO.test(input.date)) throw new LedgerError("INVALID_INPUT", "Enter the date on the old document.");
  if (input.date > input.goLiveDate) throw new LedgerError("INVALID_INPUT", "The old document must be dated before the go-live date.");
  const due = input.dueDate?.trim() || null;
  if (due && !ISO.test(due)) throw new LedgerError("INVALID_INPUT", "Enter the due date as a date, or leave it empty.");
  return { date: toDbDate(input.date), dueDate: due ? toDbDate(due) : null };
}

function documentNumber(raw: string) {
  const number = raw.trim();
  if (!number) throw new LedgerError("INVALID_INPUT", "Enter the number on the old document.");
  if (number.length > 60) throw new LedgerError("INVALID_INPUT", "Keep the document number under 60 characters.");
  return `OB-${number}`;
}

async function checkProject(tx: Tx, companyId: string, projectId: string | null | undefined) {
  const id = projectId?.trim() || null;
  if (!id) return null;
  const project = await tx.project.findFirst({ where: { id, companyId }, select: { id: true } });
  if (!project) throw new LedgerError("INVALID_INPUT", "The project was not found.");
  return id;
}

export type OpeningInvoiceInput = {
  companyId: string;
  goLiveDate: string;
  customerId: string;
  /** The number on the old invoice. */
  number: string;
  date: string;
  dueDate?: string | null;
  /** What the customer still owes on it, retention apart. */
  amount: string;
  /** Retention still held on it. */
  retention?: string | null;
  projectId?: string | null;
};

/** An invoice the customer had not paid at go-live. */
export async function recordOpeningInvoice(db: Db, input: OpeningInvoiceInput, actor: Actor): Promise<{ id: string; number: string }> {
  requireOpening(actor);
  const owed = amount(input.amount, "what the customer still owes", { allowZero: true });
  const retention = amount(input.retention, "the retention held", { allowZero: true });
  if (owed + retention === 0n) throw new LedgerError("INVALID_INPUT", "Enter what the customer still owes, or the retention held.");
  const { date, dueDate } = dates(input);
  const number = documentNumber(input.number);

  return db.$transaction(async (tx) => {
    const customer = await tx.party.findFirst({ where: { id: input.customerId, companyId: input.companyId, isCustomer: true } });
    if (!customer) throw new LedgerError("INVALID_INPUT", "Choose the customer.");
    const projectId = await checkProject(tx, input.companyId, input.projectId);
    if (await tx.invoice.findFirst({ where: { companyId: input.companyId, number } })) {
      throw new LedgerError("INVALID_INPUT", `Old invoice ${input.number.trim()} is already brought forward.`);
    }
    const accounts = await systemAccounts(tx, input.companyId, ["receivable", "retention", "openingClearing"], "opening balances");
    const total = fromPaisa(owed + retention);
    const voucher = await createAndPostVoucherInTx(
      tx,
      {
        companyId: input.companyId,
        type: "JOURNAL",
        date: input.goLiveDate,
        narration: `Unpaid invoice ${input.number.trim()} of ${customer.name}, brought forward from the old books`,
        reference: OPENING_DOCUMENT_REFERENCE,
        lines: [
          ...(owed > 0n ? [{ accountId: accounts.receivable, debit: fromPaisa(owed), partyId: customer.id, projectId }] : []),
          ...(retention > 0n ? [{ accountId: accounts.retention, debit: fromPaisa(retention), partyId: customer.id, projectId }] : []),
          { accountId: accounts.openingClearing, credit: total },
        ],
      },
      actor,
    );
    const invoice = await tx.invoice.create({
      data: {
        companyId: input.companyId,
        number,
        customerId: customer.id,
        projectId,
        date,
        dueDate,
        status: "POSTED",
        subtotal: total,
        total,
        retentionAmount: fromPaisa(retention),
        isOpening: true,
        notes: "Brought forward from the old books at go-live.",
        voucherId: voucher.id,
        createdById: actor.id,
        lines: {
          create: [
            {
              lineNo: 1,
              description: `Unpaid balance of invoice ${input.number.trim()} from the old books`,
              unitPrice: total,
              lineTotal: total,
              incomeAccountId: accounts.openingClearing,
            },
          ],
        },
      },
    });
    await writeAudit(tx, { companyId: input.companyId, userId: actor.id, action: "CREATE", entity: "invoice", entityId: invoice.id, after: { opening: true, number, owed: fromPaisa(owed), retention: fromPaisa(retention) } });
    return { id: invoice.id, number };
  });
}

export type OpeningBillInput = {
  companyId: string;
  goLiveDate: string;
  supplierId: string;
  /** The supplier's invoice number. */
  number: string;
  date: string;
  dueDate?: string | null;
  /** What is still owed, in BDT. */
  amount: string;
  /** For a foreign supplier: what is still owed in their currency, and the rate it was booked at. */
  foreignAmount?: string | null;
  fxRate?: string | null;
  projectId?: string | null;
};

/** A bill not yet paid at go-live. A foreign bill keeps its booked rate, so payment posts the exchange difference. */
export async function recordOpeningBill(db: Db, input: OpeningBillInput, actor: Actor): Promise<{ id: string; number: string }> {
  requireOpening(actor);
  const { date, dueDate } = dates(input);
  const number = documentNumber(input.number);

  return db.$transaction(async (tx) => {
    const supplier = await tx.party.findFirst({ where: { id: input.supplierId, companyId: input.companyId, isSupplier: true } });
    if (!supplier) throw new LedgerError("INVALID_INPUT", "Choose the supplier.");
    const projectId = await checkProject(tx, input.companyId, input.projectId);
    const foreign = supplier.isForeign && supplier.currency !== "BDT";
    let owed: bigint;
    let foreignOwed: bigint | null = null;
    let rate = "1";
    if (foreign) {
      foreignOwed = amount(input.foreignAmount, `what is still owed in ${supplier.currency}`);
      const rateText = (input.fxRate ?? "").trim();
      let scaled: bigint;
      try {
        scaled = toScaled(rateText, 6, "exchange rate");
      } catch {
        throw new LedgerError("INVALID_INPUT", "Enter the exchange rate the bill was booked at.");
      }
      if (scaled <= 0n) throw new LedgerError("INVALID_INPUT", "Enter the exchange rate the bill was booked at.");
      rate = rateText;
      // BDT at the booked rate, to the paisa.
      owed = divRound(foreignOwed * scaled, 1_000_000n);
    } else {
      owed = amount(input.amount, "what is still owed");
    }
    if (await tx.bill.findFirst({ where: { companyId: input.companyId, number } })) {
      throw new LedgerError("INVALID_INPUT", `Old bill ${input.number.trim()} is already brought forward.`);
    }
    const accounts = await systemAccounts(tx, input.companyId, ["payable", "openingClearing"], "opening balances");
    const total = fromPaisa(owed);
    const voucher = await createAndPostVoucherInTx(
      tx,
      {
        companyId: input.companyId,
        type: "JOURNAL",
        date: input.goLiveDate,
        narration: `Unpaid bill ${input.number.trim()} of ${supplier.name}, brought forward from the old books`,
        reference: OPENING_DOCUMENT_REFERENCE,
        lines: [
          { accountId: accounts.openingClearing, debit: total },
          { accountId: accounts.payable, credit: total, partyId: supplier.id, projectId },
        ],
      },
      actor,
    );
    const lineAmount = foreignOwed !== null ? fromPaisa(foreignOwed) : total;
    const bill = await tx.bill.create({
      data: {
        companyId: input.companyId,
        number,
        supplierInvoiceNo: input.number.trim(),
        supplierId: supplier.id,
        projectId,
        date,
        dueDate,
        status: "POSTED",
        currency: foreign ? supplier.currency : "BDT",
        fxRate: rate,
        foreignTotal: foreignOwed !== null ? fromPaisa(foreignOwed) : null,
        subtotal: total,
        total,
        isOpening: true,
        notes: "Brought forward from the old books at go-live.",
        voucherId: voucher.id,
        createdById: actor.id,
        lines: {
          create: [
            {
              lineNo: 1,
              description: `Unpaid balance of bill ${input.number.trim()} from the old books`,
              unitPrice: lineAmount,
              lineTotal: lineAmount,
              expenseAccountId: accounts.openingClearing,
              projectId,
            },
          ],
        },
      },
    });
    await writeAudit(tx, { companyId: input.companyId, userId: actor.id, action: "CREATE", entity: "bill", entityId: bill.id, after: { opening: true, number, owed: total } });
    return { id: bill.id, number };
  });
}

export const ADVANCE_KINDS = ["CUSTOMER", "SUPPLIER", "STAFF"] as const;
export type AdvanceKind = (typeof ADVANCE_KINDS)[number];

/**
 * An advance held at go-live: paid to us by a customer, paid by us to a supplier, or held by an
 * employee. For an employee, a negative amount is what the company owes them.
 */
export async function recordOpeningAdvance(
  db: Db,
  input: { companyId: string; goLiveDate: string; kind: AdvanceKind; partyId: string; amount: string; note?: string | null },
  actor: Actor,
): Promise<{ voucherId: string }> {
  requireOpening(actor);
  if (!ISO.test(input.goLiveDate)) throw new LedgerError("INVALID_INPUT", "Choose the go-live date.");
  if (!ADVANCE_KINDS.includes(input.kind)) throw new LedgerError("INVALID_INPUT", "Choose whose advance it is.");
  const value = amount(input.amount, "the advance", { allowNegative: input.kind === "STAFF" });

  return db.$transaction(async (tx) => {
    const party = await tx.party.findFirst({
      where: {
        id: input.partyId,
        companyId: input.companyId,
        ...(input.kind === "CUSTOMER" ? { isCustomer: true } : input.kind === "SUPPLIER" ? { isSupplier: true } : { isEmployee: true }),
      },
    });
    if (!party) throw new LedgerError("INVALID_INPUT", `Choose the ${input.kind === "STAFF" ? "employee" : input.kind.toLowerCase()}.`);
    const key = input.kind === "CUSTOMER" ? "customerAdvances" : input.kind === "SUPPLIER" ? "supplierAdvances" : "staffAdvances";
    const accounts = await systemAccounts(tx, input.companyId, [key, "openingClearing"], "opening balances");
    const advance = accounts[key];
    const abs = fromPaisa(value < 0n ? -value : value);
    // The advance account takes a debit when it is ours to get back, a credit when we owe it.
    const advanceIsDebit = input.kind === "SUPPLIER" || (input.kind === "STAFF" && value > 0n);
    const voucher = await createAndPostVoucherInTx(
      tx,
      {
        companyId: input.companyId,
        type: "JOURNAL",
        date: input.goLiveDate,
        narration: `${input.kind === "CUSTOMER" ? "Advance from" : input.kind === "SUPPLIER" ? "Advance to" : value > 0n ? "Advance held by" : "Owed to"} ${party.name}, brought forward from the old books${input.note?.trim() ? `: ${input.note.trim()}` : ""}`,
        reference: OPENING_DOCUMENT_REFERENCE,
        lines: advanceIsDebit
          ? [
              { accountId: advance, debit: abs, partyId: party.id },
              { accountId: accounts.openingClearing, credit: abs },
            ]
          : [
              { accountId: accounts.openingClearing, debit: abs },
              { accountId: advance, credit: abs, partyId: party.id },
            ],
      },
      actor,
    );
    return { voucherId: voucher.id };
  });
}

/**
 * Takes back an opening invoice, bill or advance entered by mistake, as long as nothing has been
 * settled against it: its voucher is reversed and the document cancelled.
 */
export async function removeOpeningEntry(db: Db, voucherId: string, companyId: string, actor: Actor): Promise<void> {
  requireOpening(actor);
  await db.$transaction(async (tx) => {
    const voucher = await tx.voucher.findFirst({
      where: { id: voucherId, companyId, reference: OPENING_DOCUMENT_REFERENCE, status: "POSTED" },
      include: {
        invoice: { select: { id: true, number: true, _count: { select: { allocations: true } } } },
        bill: { select: { id: true, number: true, _count: { select: { allocations: true } } } },
      },
    });
    if (!voucher) throw new LedgerError("NOT_FOUND", "Opening entry not found.");
    if ((voucher.invoice?._count.allocations ?? 0) > 0 || (voucher.bill?._count.allocations ?? 0) > 0) {
      throw new LedgerError("INVALID_INPUT", "Something has already been received or paid against it, so it cannot be removed.");
    }
    await reverseVoucherInTx(tx, voucherId, companyId, actor, { date: toIso(voucher.date), reason: "Opening entry removed", allowOpening: true });
    // The old number is freed, so the document can be entered again correctly.
    const removed = (number: string) => `${number} (removed, ${voucher.number})`;
    if (voucher.invoice) await tx.invoice.update({ where: { id: voucher.invoice.id }, data: { status: "CANCELLED", number: removed(voucher.invoice.number) } });
    if (voucher.bill) await tx.bill.update({ where: { id: voucher.bill.id }, data: { status: "CANCELLED", number: removed(voucher.bill.number) } });
  });
}

const toIso = (date: Date) => date.toISOString().slice(0, 10);

/** Everything brought over from the old books, and whether 3900 Opening balances clearing is back to zero. */
export async function openingStatus(db: Db, companyId: string) {
  const clearing = await db.account.findFirst({ where: { companyId, code: SYSTEM_ACCOUNT_CODES.openingClearing }, select: { id: true } });
  const [journal, sums, invoices, bills, advances] = await Promise.all([
    db.voucher.findFirst({
      where: { companyId, reference: OPENING_BALANCES_REFERENCE, status: "POSTED", reversedBy: { is: null } },
      select: { id: true, number: true, date: true },
    }),
    clearing ? db.ledgerEntry.aggregate({ where: { companyId, accountId: clearing.id }, _sum: { debit: true, credit: true } }) : null,
    db.invoice.findMany({
      where: { companyId, isOpening: true, status: "POSTED" },
      orderBy: [{ date: "asc" }, { number: "asc" }],
      select: { id: true, number: true, date: true, dueDate: true, total: true, retentionAmount: true, voucherId: true, customer: { select: { name: true } }, project: { select: { code: true } } },
    }),
    db.bill.findMany({
      where: { companyId, isOpening: true, status: "POSTED" },
      orderBy: [{ date: "asc" }, { number: "asc" }],
      select: { id: true, number: true, date: true, dueDate: true, total: true, currency: true, foreignTotal: true, voucherId: true, supplier: { select: { name: true } }, project: { select: { code: true } } },
    }),
    db.voucher.findMany({
      where: { companyId, reference: OPENING_DOCUMENT_REFERENCE, status: "POSTED", reversedBy: { is: null }, invoice: { is: null }, bill: { is: null } },
      orderBy: { number: "asc" },
      select: { id: true, number: true, narration: true, totalAmount: true },
    }),
  ]);
  const balance = sums ? paisa(sums._sum.debit) - paisa(sums._sum.credit) : 0n;
  const sum = (rows: { total: { toString(): string } }[]) => fromPaisa(rows.reduce((s, r) => s + paisa(r.total), 0n));
  return {
    clearingAccountId: clearing?.id ?? null,
    /** Debit positive. Zero once the account journal carries the documents' total. */
    clearingBalance: fromPaisa(balance),
    journal,
    invoices,
    bills,
    advances,
    totals: { invoices: sum(invoices), bills: sum(bills) },
  };
}
