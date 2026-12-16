/**
 * Debit notes on purchase bills (PRD AP-7).
 *
 * A decrease records goods returned or a price cut; the supplier confirms it with their
 * Mushak 6.7 credit note. An increase records a price the supplier raised with their Mushak 6.8
 * debit note. Posting creates a DEBIT_NOTE voucher with its own serial (DN-2627-00001):
 *   Decrease  Dr 2100 Payable (up to what is still owed on the bill), Dr 1310 Advances to suppliers
 *             (the rest, when the bill was already paid), Cr cost account(s), Cr 1410 Input VAT
 *   Increase  Dr cost account(s), Dr 1410 Input VAT, Cr 2100 Payable
 * VAT follows the bill: when its input VAT was claimed, the change goes to 1410; otherwise the
 * VAT is part of the cost. Taka bills only.
 */
import type { DebitNoteDirection } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { creditLine, splitCredit } from "../../lib/credit-note-math.ts";
import { fromDbDate, toDbDate } from "../../lib/dates.ts";
import { divRound, toScaled } from "../../lib/invoice-math.ts";
import { isImportTax } from "../../lib/landed-cost.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can } from "../../lib/permissions.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import { systemAccounts, type SystemAccount } from "../ledger/system-accounts.ts";
import type { Actor, Db, Tx, VoucherLineInput } from "../ledger/types.ts";
import { createAndPostVoucherInTx } from "../ledger/vouchers.ts";
import { inputVatClaimable } from "./bills.ts";
import { settledByBill } from "./payables.ts";

export type DebitNoteLineInput = {
  billLineId: string;
  /** Quantity returned (decreases); optional. */
  quantity?: string | null;
  /** Value changed before VAT; for a return it is worked out from the quantity when empty. */
  amount?: string | null;
};

export type DebitNoteInput = {
  companyId: string;
  billId: string;
  date: string;
  direction: string;
  reason: string;
  supplierDocNo?: string | null;
  lines: DebitNoteLineInput[];
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const paisa = (value: { toString(): string } | null | undefined) => toPaisa(value?.toString() ?? "0");

function requirePermission(actor: Actor, permission: "documents.draft" | "documents.post", message: string) {
  if (!can(actor.roles, permission)) throw new LedgerError("NOT_ALLOWED", message);
}

/** What posted decreases have already taken off each line of a bill. */
async function decreasedByBillLine(db: Db | Tx, billId: string) {
  const rows = await db.debitNoteLine.groupBy({
    by: ["billLineId"],
    where: { debitNote: { billId, status: "POSTED", direction: "DECREASE" } },
    _sum: { quantity: true, amount: true, vatAmount: true },
  });
  return new Map(
    rows.map((row) => [
      row.billLineId,
      { quantity: row._sum.quantity?.toString() ?? "0", amount: row._sum.amount?.toString() ?? "0", vat: row._sum.vatAmount?.toString() ?? "0" },
    ]),
  );
}

async function prepareDebitNote(tx: Tx, input: DebitNoteInput) {
  if (!input.date || !ISO_DATE.test(input.date)) throw new LedgerError("INVALID_INPUT", "Choose the debit note date.");
  if (input.direction !== "DECREASE" && input.direction !== "INCREASE") {
    throw new LedgerError("INVALID_INPUT", "Choose whether we owe the supplier less or more.");
  }
  const reason = input.reason.trim();
  if (!reason) throw new LedgerError("INVALID_INPUT", "Say why, e.g. 3 panels returned damaged.");
  if (reason.length > 300) throw new LedgerError("INVALID_INPUT", "Keep the reason under 300 characters.");
  const supplierDocNo = input.supplierDocNo?.trim() || null;
  if (supplierDocNo && supplierDocNo.length > 60) throw new LedgerError("INVALID_INPUT", "Keep the supplier's number under 60 characters.");

  const bill = await tx.bill.findFirst({
    where: { id: input.billId, companyId: input.companyId },
    include: { lines: { orderBy: { lineNo: "asc" }, include: { vatRate: { select: { rate: true } } } }, supplier: true },
  });
  if (!bill) throw new LedgerError("NOT_FOUND", "Bill not found.");
  if (bill.status !== "POSTED") throw new LedgerError("INVALID_STATUS", "Only posted bills can be changed with a debit note.");
  if (bill.isOpening) {
    throw new LedgerError("INVALID_INPUT", "This balance came over from the old books. Correct it there, or remove and enter it again on the Opening balances page.");
  }
  if (bill.currency !== "BDT") {
    throw new LedgerError("INVALID_INPUT", "Debit notes are for Taka bills. Correct a foreign bill with a journal for now.");
  }
  if (input.date < fromDbDate(bill.date)) throw new LedgerError("INVALID_INPUT", "A debit note cannot be dated before its bill.");

  const wanted = input.lines.filter((line) => line.quantity?.trim() || line.amount?.trim());
  if (wanted.length === 0) throw new LedgerError("INVALID_INPUT", "Enter what changes on at least one line.");
  const ids = wanted.map((line) => line.billLineId);
  if (new Set(ids).size !== ids.length) throw new LedgerError("INVALID_INPUT", "Each bill line can appear only once.");

  const byId = new Map(bill.lines.map((line) => [line.id, line]));
  const decreased: Awaited<ReturnType<typeof decreasedByBillLine>> =
    input.direction === "DECREASE" ? await decreasedByBillLine(tx, bill.id) : new Map();

  const lines = wanted.map((request, i) => {
    const line = byId.get(request.billLineId);
    if (!line) throw new LedgerError("INVALID_INPUT", "One of the lines is not on this bill.");
    const label = `Bill line ${line.lineNo} (${line.description})`;
    try {
      if (input.direction === "DECREASE") {
        const before = decreased.get(line.id) ?? { quantity: "0", amount: "0", vat: "0" };
        const amounts = creditLine(
          {
            quantity: line.quantity.toString(),
            net: fromPaisa(paisa(line.lineTotal) - paisa(line.vatAmount)),
            vat: line.vatAmount.toString(),
            vatRate: line.vatRate?.rate.toString() ?? null,
            creditedQuantity: before.quantity,
            creditedNet: before.amount,
            creditedVat: before.vat,
          },
          { quantity: request.quantity, amount: request.amount },
        );
        return { line, lineNo: i + 1, quantity: amounts.quantity, amount: amounts.amount, vat: amounts.vat, total: amounts.total };
      }
      const value = toPaisa(request.amount?.trim() || "0");
      if (value <= 0n) throw new RangeError("enter the value added, more than zero.");
      const rate = line.vatRate ? toScaled(line.vatRate.rate.toString(), 4, "VAT rate") : 0n;
      const vat = divRound(value * rate, 1_000_000n);
      let quantity: string | null = null;
      if (request.quantity?.trim()) {
        const thousandths = toScaled(request.quantity.trim(), 3, "Quantity");
        if (thousandths <= 0n) throw new RangeError("the quantity must be more than zero.");
        quantity = `${thousandths / 1000n}.${(thousandths % 1000n).toString().padStart(3, "0")}`;
      }
      return { line, lineNo: i + 1, quantity, amount: fromPaisa(value), vat: fromPaisa(vat), total: fromPaisa(value + vat) };
    } catch (error) {
      if (error instanceof LedgerError) throw error;
      const message = error instanceof Error ? error.message : "check the numbers.";
      throw new LedgerError("INVALID_INPUT", `${label}: ${message}`);
    }
  });

  const sum = (key: "amount" | "vat" | "total") => fromPaisa(lines.reduce((acc, line) => acc + toPaisa(line[key]), 0n));
  return {
    bill,
    header: {
      billId: bill.id,
      date: toDbDate(input.date),
      direction: input.direction as DebitNoteDirection,
      reason,
      supplierDocNo,
      subtotal: sum("amount"),
      vatTotal: sum("vat"),
      total: sum("total"),
    },
    lines,
  };
}

const toRows = (lines: Awaited<ReturnType<typeof prepareDebitNote>>["lines"]) =>
  lines.map((line) => ({
    lineNo: line.lineNo,
    billLineId: line.line.id,
    quantity: line.quantity,
    amount: line.amount,
    vatAmount: line.vat,
    lineTotal: line.total,
  }));

export async function createDraftDebitNote(db: Db, input: DebitNoteInput, actor: Actor): Promise<{ id: string }> {
  requirePermission(actor, "documents.draft", "Your role cannot create debit notes.");
  return db.$transaction(async (tx) => {
    const { header, lines } = await prepareDebitNote(tx, input);
    const note = await tx.debitNote.create({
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
      entity: "debit_note",
      entityId: note.id,
      after: { billId: header.billId, direction: header.direction, total: header.total },
    });
    return { id: note.id };
  });
}

export async function updateDraftDebitNote(
  db: Db,
  debitNoteId: string,
  input: Omit<DebitNoteInput, "billId">,
  actor: Actor,
): Promise<{ id: string }> {
  requirePermission(actor, "documents.draft", "Your role cannot edit debit notes.");
  return db.$transaction(async (tx) => {
    const existing = await tx.debitNote.findUnique({ where: { id: debitNoteId } });
    if (!existing || existing.companyId !== input.companyId) throw new LedgerError("NOT_FOUND", "Debit note not found.");
    if (existing.status !== "DRAFT") throw new LedgerError("INVALID_STATUS", "Only draft debit notes can be edited.");
    const { header, lines } = await prepareDebitNote(tx, { ...input, billId: existing.billId });
    await tx.debitNoteLine.deleteMany({ where: { debitNoteId } });
    await tx.debitNote.update({ where: { id: debitNoteId }, data: { ...header, lines: { create: toRows(lines) } } });
    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "debit_note",
      entityId: debitNoteId,
      before: { total: existing.total.toString() },
      after: { total: header.total },
    });
    return { id: debitNoteId };
  });
}

export async function cancelDebitNote(db: Db, debitNoteId: string, companyId: string, actor: Actor): Promise<void> {
  requirePermission(actor, "documents.draft", "Your role cannot cancel debit notes.");
  await db.$transaction(async (tx) => {
    const updated = await tx.debitNote.updateMany({ where: { id: debitNoteId, companyId, status: "DRAFT" }, data: { status: "CANCELLED" } });
    if (updated.count !== 1) throw new LedgerError("INVALID_STATUS", "Only draft debit notes can be cancelled.");
    await writeAudit(tx, { companyId, userId: actor.id, action: "CANCEL", entity: "debit_note", entityId: debitNoteId });
  });
}

export async function postDebitNote(
  db: Db,
  debitNoteId: string,
  companyId: string,
  actor: Actor,
): Promise<{ id: string; number: string; supplierOwesUs: string }> {
  requirePermission(actor, "documents.post", "Your role cannot post debit notes.");

  return db.$transaction(async (tx) => {
    const note = await tx.debitNote.findUnique({ where: { id: debitNoteId }, include: { lines: { orderBy: { lineNo: "asc" } } } });
    if (!note || note.companyId !== companyId) throw new LedgerError("NOT_FOUND", "Debit note not found.");
    if (note.status !== "DRAFT") throw new LedgerError("INVALID_STATUS", "Only draft debit notes can be posted.");

    // Check again against everything posted since the draft was saved.
    const { bill, header, lines } = await prepareDebitNote(tx, {
      companyId,
      billId: note.billId,
      date: fromDbDate(note.date),
      direction: note.direction,
      reason: note.reason,
      supplierDocNo: note.supplierDocNo,
      lines: note.lines.map((line) => ({
        billLineId: line.billLineId,
        quantity: line.quantity?.toString() ?? null,
        amount: line.amount.toString(),
      })),
    });
    if (header.total !== fromPaisa(paisa(note.total))) {
      throw new LedgerError("CONFLICT", "The bill changed since this draft was saved. Open the draft, check it and save it again.");
    }

    const decrease = header.direction === "DECREASE";
    const claimable = inputVatClaimable(bill.supplier, bill.supplierInvoiceNo);
    const vat = toPaisa(header.vatTotal);
    const total = toPaisa(header.total);

    let toPayable = total;
    let toAdvance = 0n;
    if (decrease) {
      const settled = (await settledByBill(tx, [bill.id])).get(bill.id)?.bdt ?? 0n;
      const split = splitCredit(header.total, fromPaisa(paisa(bill.total) - settled), "0");
      toPayable = toPaisa(split.receivable);
      toAdvance = toPaisa(split.customerCredit);
    }

    const keys: SystemAccount[] = [];
    if (toPayable > 0n) keys.push("payable");
    if (toAdvance > 0n) keys.push("supplierAdvances");
    if (claimable && vat > 0n) keys.push("inputVat");
    const accounts = await systemAccounts(tx, companyId, keys, "debit notes");

    const party = bill.supplierId;
    const costLines: VoucherLineInput[] = lines.map((line) => {
      const cost = toPaisa(line.amount) + (claimable ? 0n : toPaisa(line.vat));
      const side = decrease ? { credit: fromPaisa(cost) } : { debit: fromPaisa(cost) };
      return {
        accountId: line.line.expenseAccountId,
        ...side,
        partyId: party,
        projectId: isImportTax(line.line.costType) ? null : (line.line.projectId ?? bill.projectId),
        narration: line.line.description,
      };
    });
    const vatLine: VoucherLineInput[] =
      claimable && vat > 0n
        ? [{ accountId: accounts.inputVat, ...(decrease ? { credit: fromPaisa(vat) } : { debit: fromPaisa(vat) }), partyId: party, narration: decrease ? "Input VAT reduced" : "Input VAT" }]
        : [];
    const ref = note.supplierDocNo ? ` (${note.supplierDocNo})` : "";
    const payableLines: VoucherLineInput[] = [];
    if (toPayable > 0n) {
      payableLines.push({
        accountId: accounts.payable,
        ...(decrease ? { debit: fromPaisa(toPayable) } : { credit: fromPaisa(toPayable) }),
        partyId: party,
        projectId: bill.projectId,
        narration: `${bill.number}${ref}`,
      });
    }
    if (toAdvance > 0n) {
      payableLines.push({ accountId: accounts.supplierAdvances, debit: fromPaisa(toAdvance), partyId: party, narration: "Owed back by the supplier" });
    }

    const voucher = await createAndPostVoucherInTx(
      tx,
      {
        companyId,
        type: "DEBIT_NOTE",
        date: fromDbDate(note.date),
        narration: `${decrease ? "Less owed" : "More owed"} to ${bill.supplier.name} on ${bill.number}: ${note.reason}`,
        reference: note.supplierDocNo,
        lines: decrease ? [...payableLines, ...costLines, ...vatLine] : [...costLines, ...vatLine, ...payableLines],
      },
      actor,
    );

    // The bill shows what is left to pay: a decrease settles part of it, an increase adds to it.
    if (toPayable > 0n) {
      await tx.allocation.create({
        data: { companyId, voucherId: voucher.id, billId: bill.id, amount: fromPaisa(decrease ? toPayable : -toPayable) },
      });
    }

    const number = voucher.number;
    const claimed = await tx.debitNote.updateMany({
      where: { id: debitNoteId, status: "DRAFT" },
      data: { status: "POSTED", number, voucherId: voucher.id },
    });
    if (claimed.count !== 1) throw new LedgerError("CONFLICT", "This debit note was just posted or changed by someone else. Reload the page.");

    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "POST",
      entity: "debit_note",
      entityId: debitNoteId,
      after: { number, bill: bill.number, direction: header.direction, total: header.total, toAdvance: fromPaisa(toAdvance) },
    });
    return { id: debitNoteId, number, supplierOwesUs: fromPaisa(toAdvance) };
  });
}

export async function listDebitNotes(db: Db, companyId: string) {
  return db.debitNote.findMany({
    where: { companyId },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 200,
    include: { bill: { select: { number: true, supplier: { select: { name: true } } } } },
  });
}

export async function getDebitNote(db: Db, companyId: string, debitNoteId: string) {
  return db.debitNote.findFirst({
    where: { id: debitNoteId, companyId },
    include: {
      company: true,
      bill: { include: { supplier: true } },
      lines: { orderBy: { lineNo: "asc" }, include: { billLine: { include: { vatRate: { select: { rate: true } } } } } },
      voucher: { select: { id: true, number: true } },
      createdBy: { select: { name: true } },
    },
  });
}

/** A posted Taka bill's lines with what posted decreases have left on each, for the form. */
export async function debitableLines(db: Db, companyId: string, billId: string) {
  const bill = await db.bill.findFirst({
    where: { id: billId, companyId },
    include: { supplier: { select: { name: true } }, lines: { orderBy: { lineNo: "asc" }, include: { vatRate: { select: { rate: true } } } } },
  });
  if (!bill) return null;
  const decreased = await decreasedByBillLine(db, bill.id);
  return {
    bill,
    rows: bill.lines.map((line) => {
      const before = decreased.get(line.id);
      return {
        billLineId: line.id,
        lineNo: line.lineNo,
        description: line.description,
        quantityLeft: String(Math.round((Number(line.quantity.toString()) - Number(before?.quantity ?? "0")) * 1000) / 1000),
        netLeft: fromPaisa(paisa(line.lineTotal) - paisa(line.vatAmount) - toPaisa(before?.amount ?? "0")),
        vatRate: line.vatRate?.rate.toString() ?? null,
      };
    }),
  };
}
