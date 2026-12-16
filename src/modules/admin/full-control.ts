/**
 * Admin full control: an Admin can change anything, without breaking the books.
 *
 * Posted documents are never altered in place (ledger entries are insert-only). Instead,
 * "Edit" on a posted document does the correction the accounting rules require and opens a
 * fresh draft, in one transaction, so it either all happens or nothing does:
 *   Voucher  → a reversal journal, then a draft copy of the voucher
 *   Invoice  → a full credit note (Mushak 6.7) for whatever is not yet credited, then a draft copy
 *   Bill     → a full decrease debit note for whatever is not yet decreased, then a draft copy
 * The original, its correction and the audit log stay, so the history is complete.
 *
 * "Delete" removes a customer, supplier or account only while nothing refers to it; once it
 * has been used it can only be deactivated.
 */
import { Prisma } from "@prisma/client";
import { fromDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { createDraftVoucherInTx, OPENING_DOCUMENT_REFERENCE, reverseVoucherInTx } from "../ledger/vouchers.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import { SYSTEM_ACCOUNT_CODES } from "../ledger/system-accounts.ts";
import { MANUAL_VOUCHER_TYPES, type Actor, type Db, type ManualVoucherType, type Tx } from "../ledger/types.ts";
import { createDraftBill } from "../purchases/bills.ts";
import { createDraftDebitNote, postDebitNote } from "../purchases/debit-notes.ts";
import { createDraftCreditNote, creditedByInvoiceLine, postCreditNote } from "../sales/credit-notes.ts";
import { createDraftInvoiceInTx } from "../sales/invoices.ts";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isAdmin(actor: Actor): boolean {
  return actor.roles.includes("ADMIN");
}

function requireAdmin(actor: Actor) {
  if (!isAdmin(actor)) throw new LedgerError("NOT_ALLOWED", "Only an Admin can do this.");
}

type CorrectionInput = { date: string; reason: string };

function checkCorrection(input: CorrectionInput): CorrectionInput {
  if (!input.date || !ISO_DATE.test(input.date)) throw new LedgerError("INVALID_INPUT", "Choose the date for the correction.");
  const reason = input.reason.trim();
  if (!reason) throw new LedgerError("INVALID_INPUT", "Say why it is being changed.");
  if (reason.length > 300) throw new LedgerError("INVALID_INPUT", "Keep the reason under 300 characters.");
  return { date: input.date, reason };
}

/**
 * Lets module functions that open their own transaction (`db.$transaction(fn)`) run inside the
 * caller's transaction instead, so several of them commit or roll back together.
 */
function joinTransaction(tx: Tx): Db {
  return new Proxy(tx, {
    get(target, property, receiver) {
      if (property === "$transaction") {
        return (fn: (inner: Tx) => unknown) => fn(tx);
      }
      return Reflect.get(target, property, receiver);
    },
  }) as unknown as Db;
}

/** Several documents are written in one go; give the database room for it. */
const LONG_TRANSACTION = { timeout: 30_000, maxWait: 10_000 };

/** Reverses a posted voucher and opens a draft copy of it to change and post again. */
export async function reopenPostedVoucher(
  db: Db,
  voucherId: string,
  companyId: string,
  actor: Actor,
  input: CorrectionInput,
): Promise<{ draftId: string; reversalNumber: string }> {
  requireAdmin(actor);
  const { date, reason } = checkCorrection(input);

  return db.$transaction(async (tx) => {
    const original = await tx.voucher.findFirst({
      where: { id: voucherId, companyId },
      include: { lines: { orderBy: { lineNo: "asc" } } },
    });
    if (!original) throw new LedgerError("NOT_FOUND", "Voucher not found.");
    if (!(MANUAL_VOUCHER_TYPES as readonly string[]).includes(original.type)) {
      throw new LedgerError(
        "INVALID_INPUT",
        `${original.number} comes from an invoice, bill or note. Open that document and use Edit there.`,
      );
    }
    if (original.reference === OPENING_DOCUMENT_REFERENCE) {
      throw new LedgerError("INVALID_INPUT", `${original.number} came from the old books. Change it on the Opening balances page.`);
    }
    if ((await tx.allocation.count({ where: { voucherId } })) > 0) {
      throw new LedgerError(
        "INVALID_INPUT",
        `${original.number} settles invoices or bills. Reverse it, then record the receipt or payment again against the right documents.`,
      );
    }

    const reversal = await reverseVoucherInTx(tx, voucherId, companyId, actor, { date, reason: `Edited by Admin: ${reason}` });
    const draft = await createDraftVoucherInTx(
      tx,
      {
        companyId,
        type: original.type as ManualVoucherType,
        date: fromDbDate(original.date),
        narration: original.narration,
        reference: original.reference,
        lines: original.lines.map((line) => ({
          accountId: line.accountId,
          debit: line.debit.toString(),
          credit: line.credit.toString(),
          partyId: line.partyId,
          projectId: line.projectId,
          narration: line.narration,
          currency: line.currency,
          fxRate: line.fxRate?.toString() ?? null,
          foreignAmount: line.foreignAmount?.toString() ?? null,
        })),
      },
      actor,
    );
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "voucher",
      entityId: original.id,
      reason,
      after: { reopenedAs: draft.id, reversal: reversal.number },
    });
    return { draftId: draft.id, reversalNumber: reversal.number };
  }, LONG_TRANSACTION);
}

/** Credits whatever is left on a posted invoice and opens a draft copy of it. */
export async function reopenPostedInvoice(
  db: Db,
  invoiceId: string,
  companyId: string,
  actor: Actor,
  input: CorrectionInput,
): Promise<{ draftId: string; creditNoteNumber: string | null }> {
  requireAdmin(actor);
  const { date, reason } = checkCorrection(input);

  return db.$transaction(async (tx) => {
    const invoice = await tx.invoice.findFirst({
      where: { id: invoiceId, companyId },
      include: { lines: { orderBy: { lineNo: "asc" } } },
    });
    if (!invoice) throw new LedgerError("NOT_FOUND", "Invoice not found.");
    if (invoice.status !== "POSTED") throw new LedgerError("INVALID_STATUS", "Only a posted invoice needs this. Edit a draft directly.");
    if (invoice.isOpening) {
      throw new LedgerError("INVALID_INPUT", "This invoice came from the old books. Change it on the Opening balances page.");
    }

    const inner = joinTransaction(tx);
    const credited = await creditedByInvoiceLine(tx, invoice.id);
    const creditLines = invoice.lines.flatMap((line) => {
      const before = credited.get(line.id);
      const net = toPaisa(line.lineTotal.toString()) - toPaisa(line.vatAmount.toString());
      const left = net - toPaisa(before?.amount ?? "0");
      if (left <= 0n) return [];
      const quantityLeft = Number(line.quantity.toString()) - Number(before?.quantity ?? "0");
      return [{ invoiceLineId: line.id, amount: fromPaisa(left), quantity: quantityLeft > 0 ? quantityLeft.toFixed(3) : null }];
    });

    let creditNoteNumber: string | null = null;
    if (creditLines.length > 0) {
      const note = await createDraftCreditNote(
        inner,
        { companyId, invoiceId, date, reason: "CANCELLATION", reasonDetail: `Edited by Admin: ${reason}`, lines: creditLines },
        actor,
      );
      creditNoteNumber = (await postCreditNote(inner, note.id, companyId, actor)).number;
    }

    const draft = await createDraftInvoiceInTx(
      tx,
      {
        companyId,
        customerId: invoice.customerId,
        projectId: invoice.projectId,
        date: fromDbDate(invoice.date),
        dueDate: invoice.dueDate ? fromDbDate(invoice.dueDate) : null,
        retentionPercent: retentionPercent(invoice.retentionAmount.toString(), invoice.total.toString()),
        notes: invoice.notes,
        lines: invoice.lines.map((line) => ({
          description: line.description,
          quantity: line.quantity.toString(),
          unit: line.unit,
          unitPrice: line.unitPrice.toString(),
          discount: line.discount.toString(),
          vatRateId: line.vatRateId,
          incomeAccountId: line.incomeAccountId,
        })),
      },
      actor,
    );
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "invoice",
      entityId: invoice.id,
      reason,
      after: { reopenedAs: draft.id, creditNote: creditNoteNumber },
    });
    return { draftId: draft.id, creditNoteNumber };
  }, LONG_TRANSACTION);
}

/** The retention held on an invoice, back as a percent of its total ("5" for 5%). */
export function retentionPercent(retention: string, total: string): string | null {
  const held = toPaisa(retention);
  const whole = toPaisa(total);
  if (held <= 0n || whole <= 0n) return null;
  // Two decimals of a percent: held * 10000 / whole, rounded.
  const hundredths = (held * 10000n * 2n + whole) / (whole * 2n);
  const text = `${hundredths / 100n}.${(hundredths % 100n).toString().padStart(2, "0")}`;
  return text.replace(/\.?0+$/, "");
}

/** Decreases whatever is left on a posted Taka bill and opens a draft copy of it. */
export async function reopenPostedBill(
  db: Db,
  billId: string,
  companyId: string,
  actor: Actor,
  input: CorrectionInput,
): Promise<{ draftId: string; debitNoteNumber: string | null }> {
  requireAdmin(actor);
  const { date, reason } = checkCorrection(input);

  return db.$transaction(async (tx) => {
    const bill = await tx.bill.findFirst({
      where: { id: billId, companyId },
      include: { lines: { orderBy: { lineNo: "asc" } }, debitNotes: { where: { status: "POSTED" }, select: { direction: true, number: true } } },
    });
    if (!bill) throw new LedgerError("NOT_FOUND", "Bill not found.");
    if (bill.status !== "POSTED") throw new LedgerError("INVALID_STATUS", "Only a posted bill needs this. Edit a draft directly.");
    if (bill.isOpening) {
      throw new LedgerError("INVALID_INPUT", "This bill came from the old books. Change it on the Opening balances page.");
    }
    if (bill.currency !== "BDT") {
      throw new LedgerError("INVALID_INPUT", "Foreign-currency bills cannot be reopened yet. Correct them with a journal voucher.");
    }
    const increase = bill.debitNotes.find((note) => note.direction === "INCREASE");
    if (increase) {
      throw new LedgerError(
        "INVALID_INPUT",
        `The price on this bill was raised by ${increase.number}. Enter a decrease debit note for that first, then use Edit.`,
      );
    }

    const inner = joinTransaction(tx);
    const decreased = await tx.debitNoteLine.groupBy({
      by: ["billLineId"],
      where: { debitNote: { billId, status: "POSTED", direction: "DECREASE" } },
      _sum: { quantity: true, amount: true },
    });
    const before = new Map(decreased.map((row) => [row.billLineId, row._sum]));
    const debitLines = bill.lines.flatMap((line) => {
      const done = before.get(line.id);
      const net = toPaisa(line.lineTotal.toString()) - toPaisa(line.vatAmount.toString());
      const left = net - toPaisa(done?.amount?.toString() ?? "0");
      if (left <= 0n) return [];
      const quantityLeft = Number(line.quantity.toString()) - Number(done?.quantity?.toString() ?? "0");
      return [{ billLineId: line.id, amount: fromPaisa(left), quantity: quantityLeft > 0 ? quantityLeft.toFixed(3) : null }];
    });

    let debitNoteNumber: string | null = null;
    if (debitLines.length > 0) {
      const note = await createDraftDebitNote(
        inner,
        { companyId, billId, date, direction: "DECREASE", reason: `Edited by Admin: ${reason}`, lines: debitLines },
        actor,
      );
      debitNoteNumber = (await postDebitNote(inner, note.id, companyId, actor)).number;
    }

    const draft = await createDraftBill(
      inner,
      {
        companyId,
        supplierId: bill.supplierId,
        supplierInvoiceNo: bill.supplierInvoiceNo,
        projectId: bill.projectId,
        date: fromDbDate(bill.date),
        dueDate: bill.dueDate ? fromDbDate(bill.dueDate) : null,
        importBillId: bill.importBillId,
        notes: bill.notes,
        lines: bill.lines.map((line) => ({
          description: line.description,
          quantity: line.quantity.toString(),
          unitPrice: line.unitPrice.toString(),
          vatRateId: line.vatRateId,
          accountId: line.expenseAccountId,
          projectId: line.projectId,
          costType: line.costType,
        })),
      },
      actor,
    );
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "bill",
      entityId: bill.id,
      reason,
      after: { reopenedAs: draft.id, debitNote: debitNoteNumber },
    });
    return { draftId: draft.id, debitNoteNumber };
  }, LONG_TRANSACTION);
}

function isStillReferenced(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return error.code === "P2003" || error.code === "P2014";
  // A foreign key with ON DELETE SET NULL tries to update ledger_entries, which the insert-only trigger refuses.
  return error instanceof Prisma.PrismaClientUnknownRequestError && error.message.includes("insert-only");
}

/**
 * The tables that still point at this row. Some foreign keys are ON DELETE SET NULL, so the
 * database would quietly unlink vouchers, projects or cheques instead of refusing: look first.
 * Child rows that are deleted with their parent (ON DELETE CASCADE) do not count as a use.
 */
async function tablesReferencing(tx: Tx, table: "parties" | "accounts", id: string): Promise<string[]> {
  const keys = await tx.$queryRaw<{ tbl: string; col: string }[]>`
    SELECT c.conrelid::regclass::text AS tbl, a.attname AS col
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f'
      AND c.confrelid = ${table}::regclass
      AND array_length(c.conkey, 1) = 1
      AND c.confdeltype <> 'c'`;
  const used: string[] = [];
  for (const { tbl, col } of keys) {
    const quotedCol = `"${col.replaceAll('"', '""')}"`;
    const rows = await tx.$queryRawUnsafe<{ found: boolean }[]>(
      `SELECT EXISTS (SELECT 1 FROM ${tbl} WHERE ${quotedCol} = $1) AS found`,
      id,
    );
    if (rows[0]?.found) used.push(tbl.replaceAll('"', "").replaceAll("_", " "));
  }
  return used;
}

/** Deletes a customer, supplier or employee record that nothing refers to yet. */
export async function deleteUnusedParty(db: Db, partyId: string, companyId: string, actor: Actor): Promise<void> {
  requireAdmin(actor);
  try {
    await db.$transaction(async (tx) => {
      const party = await tx.party.findFirst({ where: { id: partyId, companyId } });
      if (!party) throw new LedgerError("NOT_FOUND", "Not found. It may have been deleted already.");
      const usedIn = await tablesReferencing(tx, "parties", partyId);
      if (usedIn.length > 0) {
        throw new LedgerError(
          "INVALID_STATUS",
          `${party.name} is already used (${usedIn.join(", ")}), so deleting it would break the books. Deactivate it instead.`,
        );
      }
      await tx.party.delete({ where: { id: partyId } });
      await writeAudit(tx, {
        companyId,
        userId: actor.id,
        action: "DELETE",
        entity: "party",
        entityId: partyId,
        before: { name: party.name, code: party.code, isCustomer: party.isCustomer, isSupplier: party.isSupplier },
      });
    });
  } catch (error) {
    if (isStillReferenced(error)) {
      throw new LedgerError(
        "INVALID_STATUS",
        "This record is already used on invoices, bills, vouchers or projects, so deleting it would break the books. Deactivate it instead.",
      );
    }
    throw error;
  }
}

/** Deletes an account that has never been posted to, is not a group with accounts under it, and is not one the system posts to. */
export async function deleteUnusedAccount(db: Db, accountId: string, companyId: string, actor: Actor): Promise<void> {
  requireAdmin(actor);
  try {
    await db.$transaction(async (tx) => {
      const account = await tx.account.findFirst({ where: { id: accountId, companyId } });
      if (!account) throw new LedgerError("NOT_FOUND", "Account not found. It may have been deleted already.");
      if ((Object.values(SYSTEM_ACCOUNT_CODES) as string[]).includes(account.code)) {
        throw new LedgerError("INVALID_INPUT", `${account.code} ${account.name} is used automatically by invoices, bills or payments, so it cannot be deleted.`);
      }
      if ((await tx.account.count({ where: { parentId: accountId } })) > 0) {
        throw new LedgerError("INVALID_INPUT", `${account.code} ${account.name} has accounts under it. Move or delete those first.`);
      }
      const usedIn = await tablesReferencing(tx, "accounts", accountId);
      if (usedIn.length > 0) {
        throw new LedgerError(
          "INVALID_STATUS",
          `${account.code} ${account.name} is already used (${usedIn.join(", ")}), so deleting it would break the books. Deactivate it instead.`,
        );
      }
      await tx.account.delete({ where: { id: accountId } });
      await writeAudit(tx, {
        companyId,
        userId: actor.id,
        action: "DELETE",
        entity: "account",
        entityId: accountId,
        before: { code: account.code, name: account.name },
      });
    });
  } catch (error) {
    if (isStillReferenced(error)) {
      throw new LedgerError(
        "INVALID_STATUS",
        "This account is already used on vouchers, invoices, bills or tax rates, so deleting it would break the books. Deactivate it instead.",
      );
    }
    throw error;
  }
}
