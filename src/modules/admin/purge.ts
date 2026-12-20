/**
 * Admin "Delete": removes a record completely, as if it had never been entered, posted or not.
 *
 * This is the one place that may delete ledger entries. It turns on app.ledger_purge for its
 * own transaction (see migration 20261218000000_admin_purge), takes the entries' amounts back
 * out of monthly_balances, and removes everything that hangs off the record, so the books
 * still balance afterwards:
 *   Voucher      → its reversal (if any), payment matches, VDS certificate, attachments, entries
 *   Invoice      → its credit notes, payment matches and voucher (payments received stay, unmatched)
 *   Bill         → its debit notes, payment matches and voucher (payments made stay, unmatched)
 *   Credit note / debit note / expense claim → the document and its voucher
 * Deleting a voucher that belongs to a document deletes that document.
 * Every delete is written to the audit trail with what was removed.
 *
 * clearAllEntries() empties every transaction at once, for a fresh start before real use.
 */
import { LedgerError } from "../ledger/errors.ts";
import { writeAudit } from "../ledger/audit.ts";
import type { Actor, Db, Tx } from "../ledger/types.ts";

const LONG_TRANSACTION = { timeout: 60_000, maxWait: 10_000 };

function requireAdmin(actor: Actor): void {
  if (!actor.roles.includes("ADMIN")) throw new LedgerError("NOT_ALLOWED", "Only an Admin can delete this.");
}

async function allowLedgerPurge(tx: Tx): Promise<void> {
  await tx.$queryRaw`SELECT set_config('app.ledger_purge', 'on', true)`;
}

/** Takes a voucher's ledger entries back out of the monthly totals the reports read. */
async function subtractMonthlyBalances(tx: Tx, voucherId: string, companyId: string): Promise<void> {
  await tx.$executeRaw`
    UPDATE monthly_balances mb
    SET debit = mb.debit - x.debit, credit = mb.credit - x.credit, updated_at = now()
    FROM (
      SELECT le.account_id, fp.id AS period_id, SUM(le.debit) AS debit, SUM(le.credit) AS credit
      FROM ledger_entries le
      JOIN fiscal_periods fp ON fp.company_id = le.company_id AND le.date BETWEEN fp.start_date AND fp.end_date
      WHERE le.voucher_id = ${voucherId}
      GROUP BY le.account_id, fp.id
    ) x
    WHERE mb.account_id = x.account_id AND mb.fiscal_period_id = x.period_id`;
  await tx.monthlyBalance.deleteMany({ where: { companyId, debit: 0, credit: 0 } });
}

async function deleteAttachments(tx: Tx, companyId: string, ownerType: string, ownerId: string): Promise<void> {
  await tx.attachment.deleteMany({ where: { companyId, ownerType, ownerId } });
}

/** Removes a voucher and what hangs off it. Documents that point at it are handled by their callers. */
async function purgeVoucherRow(tx: Tx, voucherId: string, companyId: string): Promise<void> {
  const voucher = await tx.voucher.findFirst({
    where: { id: voucherId, companyId },
    select: { id: true, reversedBy: { select: { id: true } } },
  });
  if (!voucher) return;
  if (voucher.reversedBy) await purgeVoucherRow(tx, voucher.reversedBy.id, companyId);
  await tx.allocation.deleteMany({ where: { voucherId } });
  await tx.vdsCertificate.deleteMany({ where: { voucherId } });
  await deleteAttachments(tx, companyId, "voucher", voucherId);
  await subtractMonthlyBalances(tx, voucherId, companyId);
  await tx.ledgerEntry.deleteMany({ where: { voucherId } });
  await tx.voucher.delete({ where: { id: voucherId } });
}

async function purgeCreditNoteRow(tx: Tx, id: string, companyId: string) {
  const note = await tx.creditNote.findFirst({ where: { id, companyId } });
  if (!note) throw new LedgerError("NOT_FOUND", "Credit note not found. It may have been deleted already.");
  await tx.creditNote.delete({ where: { id } });
  if (note.voucherId) await purgeVoucherRow(tx, note.voucherId, companyId);
  return { entity: "credit_note", label: note.number, total: note.total.toString(), status: note.status };
}

async function purgeDebitNoteRow(tx: Tx, id: string, companyId: string) {
  const note = await tx.debitNote.findFirst({ where: { id, companyId } });
  if (!note) throw new LedgerError("NOT_FOUND", "Debit note not found. It may have been deleted already.");
  await tx.debitNote.delete({ where: { id } });
  if (note.voucherId) await purgeVoucherRow(tx, note.voucherId, companyId);
  return { entity: "debit_note", label: note.number, total: note.total.toString(), status: note.status };
}

async function purgeInvoiceRow(tx: Tx, id: string, companyId: string) {
  const invoice = await tx.invoice.findFirst({ where: { id, companyId }, include: { creditNotes: { select: { id: true } } } });
  if (!invoice) throw new LedgerError("NOT_FOUND", "Invoice not found. It may have been deleted already.");
  for (const note of invoice.creditNotes) await purgeCreditNoteRow(tx, note.id, companyId);
  await tx.allocation.deleteMany({ where: { invoiceId: id } });
  await tx.invoice.delete({ where: { id } });
  if (invoice.voucherId) await purgeVoucherRow(tx, invoice.voucherId, companyId);
  return { entity: "invoice", label: invoice.number, total: invoice.total.toString(), status: invoice.status };
}

async function purgeBillRow(tx: Tx, id: string, companyId: string) {
  const bill = await tx.bill.findFirst({ where: { id, companyId }, include: { debitNotes: { select: { id: true } } } });
  if (!bill) throw new LedgerError("NOT_FOUND", "Bill not found. It may have been deleted already.");
  for (const note of bill.debitNotes) await purgeDebitNoteRow(tx, note.id, companyId);
  await tx.allocation.deleteMany({ where: { billId: id } });
  await tx.bill.delete({ where: { id } });
  if (bill.voucherId) await purgeVoucherRow(tx, bill.voucherId, companyId);
  return { entity: "bill", label: bill.number, total: bill.total.toString(), status: bill.status };
}

async function purgeExpenseClaimRow(tx: Tx, id: string, companyId: string) {
  const claim = await tx.expenseClaim.findFirst({ where: { id, companyId } });
  if (!claim) throw new LedgerError("NOT_FOUND", "Expense not found. It may have been deleted already.");
  await deleteAttachments(tx, companyId, "expense_claim", id);
  await tx.expenseClaim.delete({ where: { id } });
  if (claim.voucherId) await purgeVoucherRow(tx, claim.voucherId, companyId);
  return { entity: "expense_claim", label: claim.description, total: claim.amount.toString(), status: claim.status };
}

/** A voucher that belongs to a document is deleted with that document. */
async function purgeVoucherAndOwner(tx: Tx, id: string, companyId: string) {
  const voucher = await tx.voucher.findFirst({
    where: { id, companyId },
    include: {
      invoice: { select: { id: true } },
      bill: { select: { id: true } },
      creditNote: { select: { id: true } },
      debitNote: { select: { id: true } },
      expenseClaim: { select: { id: true } },
    },
  });
  if (!voucher) throw new LedgerError("NOT_FOUND", "Voucher not found. It may have been deleted already.");
  if (voucher.invoice) return purgeInvoiceRow(tx, voucher.invoice.id, companyId);
  if (voucher.bill) return purgeBillRow(tx, voucher.bill.id, companyId);
  if (voucher.creditNote) return purgeCreditNoteRow(tx, voucher.creditNote.id, companyId);
  if (voucher.debitNote) return purgeDebitNoteRow(tx, voucher.debitNote.id, companyId);
  if (voucher.expenseClaim) return purgeExpenseClaimRow(tx, voucher.expenseClaim.id, companyId);
  await purgeVoucherRow(tx, id, companyId);
  return {
    entity: "voucher",
    label: voucher.number ?? `${voucher.type} draft`,
    total: voucher.totalAmount.toString(),
    status: voucher.status,
  };
}

async function purgeProjectRow(tx: Tx, id: string, companyId: string) {
  const project = await tx.project.findFirst({ where: { id, companyId } });
  if (!project) throw new LedgerError("NOT_FOUND", "Project not found. It may have been deleted already.");
  // Entries and documents tagged with the project keep their amounts and lose only the tag.
  await tx.project.delete({ where: { id } });
  return { entity: "project", label: `${project.code} ${project.name}`, total: null, status: project.status };
}

async function purgeChequeRow(tx: Tx, id: string, companyId: string) {
  const cheque = await tx.cheque.findFirst({ where: { id, companyId } });
  if (!cheque) throw new LedgerError("NOT_FOUND", "Cheque not found. It may have been deleted already.");
  // A linked receipt or payment voucher is a separate entry and stays; delete it from Vouchers if needed.
  await tx.cheque.delete({ where: { id } });
  return { entity: "cheque", label: `${cheque.chequeNo} (${cheque.bankName})`, total: cheque.amount.toString(), status: cheque.status };
}

async function purgeRecurringRow(tx: Tx, kind: "recurring_voucher" | "recurring_invoice", id: string, companyId: string) {
  if (kind === "recurring_voucher") {
    const row = await tx.recurringVoucher.findFirst({ where: { id, companyId } });
    if (!row) throw new LedgerError("NOT_FOUND", "Not found. It may have been deleted already.");
    await tx.recurringVoucher.delete({ where: { id } });
    return { entity: kind, label: row.name, total: null, status: null };
  }
  const row = await tx.recurringInvoice.findFirst({ where: { id, companyId } });
  if (!row) throw new LedgerError("NOT_FOUND", "Not found. It may have been deleted already.");
  await tx.recurringInvoice.delete({ where: { id } });
  return { entity: kind, label: row.name, total: null, status: null };
}

export const PURGE_KINDS = [
  "voucher",
  "invoice",
  "bill",
  "credit_note",
  "debit_note",
  "expense_claim",
  "project",
  "cheque",
  "recurring_voucher",
  "recurring_invoice",
] as const;
export type PurgeKind = (typeof PURGE_KINDS)[number];

export function isPurgeKind(value: string): value is PurgeKind {
  return (PURGE_KINDS as readonly string[]).includes(value);
}

/** Admin only: removes one record completely, with everything that hangs off it. */
export async function purgeRecord(db: Db, kind: PurgeKind, id: string, companyId: string, actor: Actor): Promise<void> {
  requireAdmin(actor);
  await db.$transaction(async (tx) => {
    await allowLedgerPurge(tx);
    let removed: { entity: string; label: string; total: string | null; status: string | null };
    switch (kind) {
      case "voucher":
        removed = await purgeVoucherAndOwner(tx, id, companyId);
        break;
      case "invoice":
        removed = await purgeInvoiceRow(tx, id, companyId);
        break;
      case "bill":
        removed = await purgeBillRow(tx, id, companyId);
        break;
      case "credit_note":
        removed = await purgeCreditNoteRow(tx, id, companyId);
        break;
      case "debit_note":
        removed = await purgeDebitNoteRow(tx, id, companyId);
        break;
      case "expense_claim":
        removed = await purgeExpenseClaimRow(tx, id, companyId);
        break;
      case "project":
        removed = await purgeProjectRow(tx, id, companyId);
        break;
      case "cheque":
        removed = await purgeChequeRow(tx, id, companyId);
        break;
      case "recurring_voucher":
      case "recurring_invoice":
        removed = await purgeRecurringRow(tx, kind, id, companyId);
        break;
    }
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "DELETE",
      entity: removed.entity,
      entityId: id,
      reason: "Deleted completely by Admin",
      before: { label: removed.label, total: removed.total, status: removed.status },
    });
  }, LONG_TRANSACTION);
}

export type ClearOptions = { parties: boolean; projects: boolean };

/**
 * Admin only: empties every transaction (vouchers, invoices, bills, notes, receipts, payments,
 * expenses, cheques, bank statements, stock movements, recurring templates, books checks and go-live sign-offs)
 * and restarts numbering. The company, chart of accounts, tax rates, periods, users and the
 * audit trail stay. Optionally customers, suppliers and employees, and projects, go too.
 */
export async function clearAllEntries(
  db: Db,
  companyId: string,
  actor: Actor,
  options: ClearOptions,
  confirmation: string,
): Promise<{ vouchers: number }> {
  requireAdmin(actor);
  if (confirmation.trim().toUpperCase() !== "CLEAR") throw new LedgerError("INVALID_INPUT", "Type the word CLEAR to confirm.");
  return db.$transaction(async (tx) => {
    await allowLedgerPurge(tx);
    const where = { companyId };
    const vouchers = await tx.voucher.count({ where });
    await tx.allocation.deleteMany({ where });
    await tx.vdsCertificate.deleteMany({ where });
    await tx.bankStatementLine.deleteMany({ where });
    await tx.reconciliation.deleteMany({ where });
    await tx.cheque.deleteMany({ where });
    await tx.creditNote.deleteMany({ where });
    await tx.debitNote.deleteMany({ where });
    await tx.expenseClaim.deleteMany({ where });
    await tx.invoice.deleteMany({ where });
    await tx.bill.deleteMany({ where });
    await tx.recurringInvoice.deleteMany({ where });
    await tx.recurringVoucher.deleteMany({ where });
    await tx.ledgerEntry.deleteMany({ where });
    await tx.monthlyBalance.deleteMany({ where });
    await tx.voucher.deleteMany({ where });
    await tx.voucherSequence.deleteMany({ where });
    await tx.booksCheck.deleteMany({ where });
    await tx.goLiveSignoff.deleteMany({ where });
    await tx.stockMovement.deleteMany({ where });
    await tx.attachment.deleteMany({ where: { companyId, ownerType: { in: ["voucher", "expense_claim"] } } });
    if (options.projects) await tx.project.deleteMany({ where });
    if (options.parties) {
      await tx.attachment.deleteMany({ where });
      await tx.party.deleteMany({ where });
    }
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "DELETE",
      entity: "all_entries",
      entityId: companyId,
      reason: "All entries cleared by Admin",
      before: { vouchers, partiesCleared: options.parties, projectsCleared: options.projects },
    });
    return { vouchers };
  }, LONG_TRANSACTION);
}
