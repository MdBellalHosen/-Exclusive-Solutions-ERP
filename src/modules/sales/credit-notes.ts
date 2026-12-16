/**
 * Credit notes (PRD AR-7, Mushak 6.7): goods returned or the price reduced on a posted invoice.
 *
 * A draft can be edited. Posting it creates one CREDIT_NOTE voucher with its own unbroken
 * serial (CN-2627-00001), which is also the Mushak 6.7 number:
 *   Dr Income account(s)      value credited, per account          project
 *   Dr Output VAT             VAT credited
 *   Cr Accounts receivable    up to what the customer still owes   customer, project
 *   Cr Retention receivable   then up to the retention still held  customer, project
 *   Cr Customer advances      anything already paid: a credit the customer can use or be refunded
 * The receivable and retention parts are recorded as settlements of the invoice.
 */
import type { CreditNoteReason } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { creditLine, splitCredit } from "../../lib/credit-note-math.ts";
import { fromDbDate, toDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can } from "../../lib/permissions.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import { systemAccounts, type SystemAccount } from "../ledger/system-accounts.ts";
import type { Actor, Db, Tx, VoucherLineInput } from "../ledger/types.ts";
import { createAndPostVoucherInTx } from "../ledger/vouchers.ts";
import { retentionCollectedByInvoice, settledByInvoice } from "./receivables.ts";

export const CREDIT_NOTE_REASONS = ["RETURN", "PRICE_REDUCTION", "CANCELLATION", "OTHER"] as const;

export type CreditNoteLineInput = {
  invoiceLineId: string;
  /** Quantity returned; empty for a price reduction. */
  quantity?: string | null;
  /** Value credited before VAT; worked out from the quantity when empty. */
  amount?: string | null;
};

export type CreditNoteInput = {
  companyId: string;
  invoiceId: string;
  date: string;
  reason: string;
  reasonDetail?: string | null;
  lines: CreditNoteLineInput[];
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function requirePermission(actor: Actor, permission: "documents.draft" | "documents.post", message: string) {
  if (!can(actor.roles, permission)) throw new LedgerError("NOT_ALLOWED", message);
}

/** What posted credit notes have already taken off each line of an invoice. */
export async function creditedByInvoiceLine(db: Db | Tx, invoiceId: string) {
  const rows = await db.creditNoteLine.groupBy({
    by: ["invoiceLineId"],
    where: { creditNote: { invoiceId, status: "POSTED" } },
    _sum: { quantity: true, amount: true, vatAmount: true },
  });
  return new Map(
    rows.map((row) => [
      row.invoiceLineId,
      {
        quantity: row._sum.quantity?.toString() ?? "0",
        amount: row._sum.amount?.toString() ?? "0",
        vat: row._sum.vatAmount?.toString() ?? "0",
      },
    ]),
  );
}

/** Checks a credit note against its invoice and what was credited before, and works out the amounts. */
async function prepareCreditNote(tx: Tx, input: CreditNoteInput) {
  if (!input.date || !ISO_DATE.test(input.date)) throw new LedgerError("INVALID_INPUT", "Choose the credit note date.");
  if (!(CREDIT_NOTE_REASONS as readonly string[]).includes(input.reason)) {
    throw new LedgerError("INVALID_INPUT", "Choose why the credit is given.");
  }
  const reasonDetail = input.reasonDetail?.trim() || null;
  if (reasonDetail && reasonDetail.length > 300) {
    throw new LedgerError("INVALID_INPUT", "Keep the reason under 300 characters.");
  }
  if (input.reason === "OTHER" && !reasonDetail) throw new LedgerError("INVALID_INPUT", "Describe the reason for the credit.");

  const invoice = await tx.invoice.findFirst({
    where: { id: input.invoiceId, companyId: input.companyId },
    include: { lines: { orderBy: { lineNo: "asc" }, include: { vatRate: { select: { rate: true } } } } },
  });
  if (!invoice) throw new LedgerError("NOT_FOUND", "Invoice not found.");
  if (invoice.status !== "POSTED") throw new LedgerError("INVALID_STATUS", "Only posted invoices can be credited.");
  if (invoice.isOpening) {
    throw new LedgerError("INVALID_INPUT", "This balance came over from the old books. Correct it there, or remove and enter it again on the Opening balances page.");
  }
  if (input.date < fromDbDate(invoice.date)) {
    throw new LedgerError("INVALID_INPUT", "A credit note cannot be dated before its invoice.");
  }

  const wanted = input.lines.filter((line) => line.quantity?.trim() || line.amount?.trim());
  if (wanted.length === 0) throw new LedgerError("INVALID_INPUT", "Enter what is credited on at least one line.");
  const ids = wanted.map((line) => line.invoiceLineId);
  if (new Set(ids).size !== ids.length) throw new LedgerError("INVALID_INPUT", "Each invoice line can appear only once.");

  const byId = new Map(invoice.lines.map((line) => [line.id, line]));
  const credited = await creditedByInvoiceLine(tx, invoice.id);

  const lines = wanted.map((request, i) => {
    const line = byId.get(request.invoiceLineId);
    if (!line) throw new LedgerError("INVALID_INPUT", "One of the lines is not on this invoice.");
    const before = credited.get(line.id) ?? { quantity: "0", amount: "0", vat: "0" };
    let amounts;
    try {
      amounts = creditLine(
        {
          quantity: line.quantity.toString(),
          net: fromPaisa(toPaisa(line.lineTotal.toString()) - toPaisa(line.vatAmount.toString())),
          vat: line.vatAmount.toString(),
          vatRate: line.vatRate?.rate.toString() ?? null,
          creditedQuantity: before.quantity,
          creditedNet: before.amount,
          creditedVat: before.vat,
        },
        { quantity: request.quantity, amount: request.amount },
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "check the numbers.";
      throw new LedgerError("INVALID_INPUT", `Invoice line ${line.lineNo} (${line.description}): ${message}`);
    }
    return {
      lineNo: i + 1,
      invoiceLineId: line.id,
      incomeAccountId: line.incomeAccountId,
      quantity: amounts.quantity,
      amount: amounts.amount,
      vatAmount: amounts.vat,
      lineTotal: amounts.total,
    };
  });

  const sum = (key: "amount" | "vatAmount" | "lineTotal") =>
    fromPaisa(lines.reduce((acc, line) => acc + toPaisa(line[key]), 0n));
  return {
    invoice,
    header: {
      invoiceId: invoice.id,
      date: toDbDate(input.date),
      reason: input.reason as CreditNoteReason,
      reasonDetail,
      subtotal: sum("amount"),
      vatTotal: sum("vatAmount"),
      total: sum("lineTotal"),
    },
    lines,
  };
}

const toRows = (lines: Awaited<ReturnType<typeof prepareCreditNote>>["lines"]) =>
  lines.map((line) => ({
    lineNo: line.lineNo,
    invoiceLineId: line.invoiceLineId,
    quantity: line.quantity,
    amount: line.amount,
    vatAmount: line.vatAmount,
    lineTotal: line.lineTotal,
  }));

export async function createDraftCreditNote(db: Db, input: CreditNoteInput, actor: Actor): Promise<{ id: string }> {
  requirePermission(actor, "documents.draft", "Your role cannot create credit notes.");
  return db.$transaction(async (tx) => {
    const { header, lines } = await prepareCreditNote(tx, input);
    const note = await tx.creditNote.create({
      data: {
        companyId: input.companyId,
        number: `DRAFT-${randomUUID().slice(0, 8).toUpperCase()}`,
        createdById: actor.id,
        ...header,
        lines: { create: toRows(lines) },
      },
    });
    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "CREATE",
      entity: "credit_note",
      entityId: note.id,
      after: { invoiceId: header.invoiceId, total: header.total },
    });
    return { id: note.id };
  });
}

export async function updateDraftCreditNote(
  db: Db,
  creditNoteId: string,
  input: Omit<CreditNoteInput, "invoiceId">,
  actor: Actor,
): Promise<{ id: string }> {
  requirePermission(actor, "documents.draft", "Your role cannot edit credit notes.");
  return db.$transaction(async (tx) => {
    const existing = await tx.creditNote.findUnique({ where: { id: creditNoteId } });
    if (!existing || existing.companyId !== input.companyId) throw new LedgerError("NOT_FOUND", "Credit note not found.");
    if (existing.status !== "DRAFT") throw new LedgerError("INVALID_STATUS", "Only draft credit notes can be edited.");
    const { header, lines } = await prepareCreditNote(tx, { ...input, invoiceId: existing.invoiceId });
    await tx.creditNoteLine.deleteMany({ where: { creditNoteId } });
    await tx.creditNote.update({ where: { id: creditNoteId }, data: { ...header, lines: { create: toRows(lines) } } });
    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "credit_note",
      entityId: creditNoteId,
      before: { total: existing.total.toString() },
      after: { total: header.total },
    });
    return { id: creditNoteId };
  });
}

export async function cancelCreditNote(db: Db, creditNoteId: string, companyId: string, actor: Actor): Promise<void> {
  requirePermission(actor, "documents.draft", "Your role cannot cancel credit notes.");
  await db.$transaction(async (tx) => {
    const updated = await tx.creditNote.updateMany({
      where: { id: creditNoteId, companyId, status: "DRAFT" },
      data: { status: "CANCELLED" },
    });
    if (updated.count !== 1) throw new LedgerError("INVALID_STATUS", "Only draft credit notes can be cancelled.");
    await writeAudit(tx, { companyId, userId: actor.id, action: "CANCEL", entity: "credit_note", entityId: creditNoteId });
  });
}

/** Posts the credit note to the ledger and gives it its Mushak 6.7 serial number. */
export async function postCreditNote(
  db: Db,
  creditNoteId: string,
  companyId: string,
  actor: Actor,
): Promise<{ id: string; number: string; customerCredit: string }> {
  requirePermission(actor, "documents.post", "Your role cannot post credit notes.");

  return db.$transaction(async (tx) => {
    const note = await tx.creditNote.findUnique({
      where: { id: creditNoteId },
      include: { lines: { orderBy: { lineNo: "asc" } }, company: true },
    });
    if (!note || note.companyId !== companyId) throw new LedgerError("NOT_FOUND", "Credit note not found.");
    if (note.status !== "DRAFT") throw new LedgerError("INVALID_STATUS", "Only draft credit notes can be posted.");
    if (!note.company.bin) {
      throw new LedgerError("INVALID_INPUT", "Add the company BIN under Settings → Company details before posting credit notes.");
    }

    // Check again against everything posted since the draft was saved.
    const { invoice, header, lines } = await prepareCreditNote(tx, {
      companyId,
      invoiceId: note.invoiceId,
      date: fromDbDate(note.date),
      reason: note.reason,
      reasonDetail: note.reasonDetail,
      lines: note.lines.map((line) => ({
        invoiceLineId: line.invoiceLineId,
        quantity: line.quantity?.toString() ?? null,
        amount: line.amount.toString(),
      })),
    });
    if (header.total !== fromPaisa(toPaisa(note.total.toString()))) {
      throw new LedgerError("CONFLICT", "The invoice changed since this draft was saved. Open the draft, check it and save it again.");
    }

    const [settled, retentionCollected] = await Promise.all([
      settledByInvoice(tx, [invoice.id]),
      retentionCollectedByInvoice(tx, [invoice.id]),
    ]);
    const held = toPaisa(invoice.retentionAmount.toString());
    const split = splitCredit(
      header.total,
      fromPaisa(toPaisa(invoice.total.toString()) - held - (settled.get(invoice.id) ?? 0n)),
      fromPaisa(held - (retentionCollected.get(invoice.id) ?? 0n)),
    );
    const toReceivable = toPaisa(split.receivable);
    const toRetention = toPaisa(split.retention);
    const toCustomer = toPaisa(split.customerCredit);
    const vat = toPaisa(header.vatTotal);

    const keys: SystemAccount[] = [];
    if (vat > 0n) keys.push("outputVat");
    if (toReceivable > 0n) keys.push("receivable");
    if (toRetention > 0n) keys.push("retention");
    if (toCustomer > 0n) keys.push("customerAdvances");
    const accounts = await systemAccounts(tx, companyId, keys, "credit notes");

    const income = new Map<string, bigint>();
    for (const line of lines) income.set(line.incomeAccountId, (income.get(line.incomeAccountId) ?? 0n) + toPaisa(line.amount));

    const party = invoice.customerId;
    const project = invoice.projectId;
    const voucherLines: VoucherLineInput[] = [];
    for (const [accountId, amount] of income) {
      if (amount > 0n) voucherLines.push({ accountId, debit: fromPaisa(amount), projectId: project, narration: "Sales reduced" });
    }
    if (vat > 0n) voucherLines.push({ accountId: accounts.outputVat, debit: fromPaisa(vat), narration: "Output VAT reduced" });
    if (toReceivable > 0n) {
      voucherLines.push({ accountId: accounts.receivable, credit: fromPaisa(toReceivable), partyId: party, projectId: project, narration: invoice.number });
    }
    if (toRetention > 0n) {
      voucherLines.push({ accountId: accounts.retention, credit: fromPaisa(toRetention), partyId: party, projectId: project, narration: `${invoice.number} retention` });
    }
    if (toCustomer > 0n) {
      voucherLines.push({ accountId: accounts.customerAdvances, credit: fromPaisa(toCustomer), partyId: party, narration: "Credit owed to the customer" });
    }

    const customer = await tx.party.findUniqueOrThrow({ where: { id: party }, select: { name: true } });
    const voucher = await createAndPostVoucherInTx(
      tx,
      {
        companyId,
        type: "CREDIT_NOTE",
        date: fromDbDate(note.date),
        narration: `Credit note to ${customer.name} against ${invoice.number}`,
        reference: invoice.number,
        lines: voucherLines,
      },
      actor,
    );

    if (toReceivable > 0n || toRetention > 0n) {
      await tx.allocation.create({
        data: {
          companyId,
          voucherId: voucher.id,
          invoiceId: invoice.id,
          amount: fromPaisa(toReceivable),
          retentionAmount: fromPaisa(toRetention),
        },
      });
    }

    const number = voucher.number;
    const claimed = await tx.creditNote.updateMany({
      where: { id: creditNoteId, status: "DRAFT" },
      data: { status: "POSTED", number, mushakNumber: number, voucherId: voucher.id },
    });
    if (claimed.count !== 1) {
      throw new LedgerError("CONFLICT", "This credit note was just posted or changed by someone else. Reload the page.");
    }

    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "POST",
      entity: "credit_note",
      entityId: creditNoteId,
      after: { number, invoice: invoice.number, total: header.total, ...split },
    });
    return { id: creditNoteId, number, customerCredit: split.customerCredit };
  });
}

export async function listCreditNotes(db: Db, companyId: string, filter: { invoiceId?: string } = {}) {
  return db.creditNote.findMany({
    where: { companyId, ...(filter.invoiceId ? { invoiceId: filter.invoiceId } : {}) },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 200,
    include: { invoice: { select: { number: true, customer: { select: { name: true } } } } },
  });
}

export async function getCreditNote(db: Db, companyId: string, creditNoteId: string) {
  return db.creditNote.findFirst({
    where: { id: creditNoteId, companyId },
    include: {
      company: true,
      invoice: { include: { customer: true, project: { select: { code: true, name: true } } } },
      lines: {
        orderBy: { lineNo: "asc" },
        include: { invoiceLine: { include: { vatRate: { select: { rate: true } } } } },
      },
      voucher: { select: { id: true, number: true, postedAt: true } },
      createdBy: { select: { name: true } },
    },
  });
}
