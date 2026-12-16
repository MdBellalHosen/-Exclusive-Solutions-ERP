/**
 * Recurring invoices for contracts billed on a schedule: O&M and consultancy fees, monthly,
 * quarterly, half-yearly or yearly (PRD business context, "Recurring invoices"). A contract is set
 * up from an invoice already entered once; each time it falls due a draft invoice is made with the
 * service period in its notes. Drafts are checked and posted like any other invoice; nothing posts
 * by itself, so Mushak 6.3 numbers are still given only on posting.
 */
import type { Prisma } from "@prisma/client";
import { fromDbDate, toDbDate } from "../../lib/dates.ts";
import { lineAmounts } from "../../lib/invoice-math.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can } from "../../lib/permissions.ts";
import { daysBetween, firstOnOrAfter, monthsAhead, servicePeriod } from "../../lib/recurring.ts";
import { addDays } from "../../lib/report-periods.ts";
import { writeAudit } from "../ledger/audit.ts";
import { isLedgerError, LedgerError } from "../ledger/errors.ts";
import { templateAuthor, type GenerateResult } from "../ledger/recurring.ts";
import type { Actor, Db, Tx } from "../ledger/types.ts";
import { createDraftInvoiceInTx, type InvoiceLineInput } from "./invoices.ts";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export const BILLING_INTERVALS = [
  { months: 1, label: "Every month" },
  { months: 3, label: "Every 3 months" },
  { months: 6, label: "Every 6 months" },
  { months: 12, label: "Every year" },
] as const;

/** A line as kept on the contract. The VAT rate is kept by its code, so a later change of rate applies. */
type ContractLine = Omit<InvoiceLineInput, "vatRateId"> & { vatCode: string | null };

function requireDrafting(actor: Actor) {
  if (!can(actor.roles, "documents.draft")) throw new LedgerError("NOT_ALLOWED", "Your role cannot set up recurring invoices.");
}

export async function createRecurringFromInvoice(
  db: Db,
  input: { companyId: string; invoiceId: string; name: string; everyMonths: number; dayOfMonth: number; startDate: string; endDate?: string | null },
  actor: Actor,
): Promise<{ id: string; nextDate: string }> {
  requireDrafting(actor);
  const name = input.name.trim();
  if (!name || name.length > 80) throw new LedgerError("INVALID_INPUT", "Give it a short name, e.g. O&M contract, Bogura plant.");
  if (!BILLING_INTERVALS.some((i) => i.months === input.everyMonths)) {
    throw new LedgerError("INVALID_INPUT", "Choose how often to bill: every month, 3 months, 6 months or year.");
  }
  if (!Number.isInteger(input.dayOfMonth) || input.dayOfMonth < 1 || input.dayOfMonth > 31) {
    throw new LedgerError("INVALID_INPUT", "Choose a day of the month from 1 to 31.");
  }
  if (!ISO.test(input.startDate)) throw new LedgerError("INVALID_INPUT", "Choose when it starts.");
  const end = input.endDate?.trim() || null;
  if (end && !ISO.test(end)) throw new LedgerError("INVALID_INPUT", "Enter the end date as a date, or leave it empty.");
  const nextDate = firstOnOrAfter(input.startDate, input.dayOfMonth);
  if (end && end < nextDate) throw new LedgerError("INVALID_INPUT", "It ends before the first invoice would be made.");

  return db.$transaction(async (tx) => {
    const invoice = await tx.invoice.findFirst({
      where: { id: input.invoiceId, companyId: input.companyId },
      include: { lines: { orderBy: { lineNo: "asc" }, include: { vatRate: { select: { code: true } } } } },
    });
    if (!invoice) throw new LedgerError("NOT_FOUND", "Invoice not found.");
    if (invoice.isOpening) throw new LedgerError("INVALID_INPUT", "An invoice brought over from the old books cannot repeat.");
    if (invoice.status === "CANCELLED") throw new LedgerError("INVALID_STATUS", "A cancelled invoice cannot repeat.");
    if (invoice.milestoneId) throw new LedgerError("INVALID_INPUT", "A milestone is billed once, so its invoice cannot repeat.");
    if (toPaisa(invoice.retentionAmount.toString()) > 0n) {
      throw new LedgerError("INVALID_INPUT", "An invoice with retention cannot repeat. Use one without retention for a service contract.");
    }

    const lines: ContractLine[] = invoice.lines.map((l) => ({
      description: l.description,
      quantity: l.quantity.toString(),
      unit: l.unit,
      unitPrice: l.unitPrice.toString(),
      discount: l.discount.toString(),
      vatCode: l.vatRate?.code ?? null,
      incomeAccountId: l.incomeAccountId,
    }));
    const dueDays = invoice.dueDate ? daysBetween(fromDbDate(invoice.date), fromDbDate(invoice.dueDate)) : null;

    const contract = await tx.recurringInvoice.create({
      data: {
        companyId: input.companyId,
        name,
        customerId: invoice.customerId,
        projectId: invoice.projectId,
        lines: lines as unknown as Prisma.InputJsonValue,
        notes: invoice.notes,
        everyMonths: input.everyMonths,
        dayOfMonth: input.dayOfMonth,
        dueDays,
        nextDate: toDbDate(nextDate),
        endDate: end ? toDbDate(end) : null,
        createdById: actor.id,
      },
    });
    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "CREATE",
      entity: "recurring_invoice",
      entityId: contract.id,
      after: { name, from: invoice.number, everyMonths: input.everyMonths, dayOfMonth: input.dayOfMonth, nextDate, endDate: end },
    });
    return { id: contract.id, nextDate };
  });
}

export async function setRecurringInvoiceActive(db: Db, id: string, companyId: string, active: boolean, actor: Actor): Promise<void> {
  requireDrafting(actor);
  await db.$transaction(async (tx) => {
    const contract = await tx.recurringInvoice.findFirst({ where: { id, companyId } });
    if (!contract) throw new LedgerError("NOT_FOUND", "Recurring invoice not found.");
    await tx.recurringInvoice.update({ where: { id }, data: { active } });
    await writeAudit(tx, { companyId, userId: actor.id, action: "UPDATE", entity: "recurring_invoice", entityId: id, before: { active: contract.active }, after: { active } });
  });
}

/** The contract's value before VAT, from its lines. */
function valueBeforeVat(lines: ContractLine[]): string {
  const total = lines.reduce((sum, l) => sum + toPaisa(lineAmounts({ quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount, vatRate: null }).total), 0n);
  return fromPaisa(total);
}

export async function listRecurringInvoices(db: Db, companyId: string) {
  const contracts = await db.recurringInvoice.findMany({
    where: { companyId },
    orderBy: [{ active: "desc" }, { nextDate: "asc" }],
    include: { customer: { select: { name: true } }, project: { select: { code: true } }, createdBy: { select: { name: true } } },
  });
  return contracts.map((c) => ({
    id: c.id,
    name: c.name,
    customerId: c.customerId,
    customer: c.customer.name,
    project: c.project?.code ?? null,
    valueBeforeVat: valueBeforeVat(c.lines as unknown as ContractLine[]),
    everyMonths: c.everyMonths,
    dayOfMonth: c.dayOfMonth,
    nextDate: fromDbDate(c.nextDate),
    endDate: c.endDate ? fromDbDate(c.endDate) : null,
    active: c.active,
    lastInvoiceId: c.lastInvoiceId,
    createdBy: c.createdBy.name,
  }));
}

/** Contracts with an invoice due on or before `today`. */
export function dueRecurringInvoiceCount(db: Db, companyId: string, today: string) {
  return db.recurringInvoice.count({ where: { companyId, active: true, nextDate: { lte: toDbDate(today) } } });
}

/** The VAT rate in effect on the date for a code, e.g. the standard rate after a change of rate. */
async function vatRateOn(tx: Tx, companyId: string, code: string, date: string): Promise<string> {
  const day = toDbDate(date);
  const rate = await tx.taxRate.findFirst({
    where: { companyId, code, kind: "VAT", active: true, effectiveFrom: { lte: day }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: day } }] },
    orderBy: { effectiveFrom: "desc" },
    select: { id: true },
  });
  if (!rate) throw new LedgerError("INVALID_INPUT", `VAT rate ${code} is not in effect on that date.`);
  return rate.id;
}

/**
 * Makes the draft invoices that are due, catching up any missed periods. Each contract's next date
 * moves on in the same transaction as its draft, so two runs at once cannot bill the same period twice.
 * Without an actor (the nightly run), each draft is made as the person who set the contract up.
 */
export async function generateDueInvoices(db: Db, companyId: string, today: string, actor?: Actor): Promise<GenerateResult> {
  if (actor) requireDrafting(actor);
  const result: GenerateResult = { created: [], failed: [] };
  const due = await db.recurringInvoice.findMany({
    where: { companyId, active: true, nextDate: { lte: toDbDate(today) } },
    orderBy: { nextDate: "asc" },
  });
  for (const contract of due) {
    const author = actor ?? (await templateAuthor(db, companyId, contract.createdById));
    if (!author) {
      result.failed.push({ template: contract.name, message: "The person who set it up can no longer make invoices. Someone else should set it up again." });
      continue;
    }
    const lines = contract.lines as unknown as ContractLine[];
    let date = fromDbDate(contract.nextDate);
    const end = contract.endDate ? fromDbDate(contract.endDate) : null;
    while (date <= today && (!end || date <= end)) {
      const next = monthsAhead(date, contract.everyMonths, contract.dayOfMonth);
      try {
        const invoiceId = await db.$transaction(async (tx) => {
          const moved = await tx.recurringInvoice.updateMany({
            where: { id: contract.id, nextDate: toDbDate(date), active: true },
            data: { nextDate: toDbDate(next), ...(end && next > end ? { active: false } : {}) },
          });
          if (moved.count === 0) return null;
          const invoiceLines: InvoiceLineInput[] = [];
          for (const { vatCode, ...line } of lines) {
            invoiceLines.push({ ...line, vatRateId: vatCode ? await vatRateOn(tx, companyId, vatCode, date) : null });
          }
          const { id } = await createDraftInvoiceInTx(
            tx,
            {
              companyId,
              customerId: contract.customerId,
              projectId: contract.projectId,
              date,
              dueDate: contract.dueDays !== null ? addDays(date, contract.dueDays) : null,
              notes: [contract.notes, `Service period: ${servicePeriod(date, contract.everyMonths)}`].filter(Boolean).join("\n"),
              lines: invoiceLines,
              recurringInvoiceId: contract.id,
            },
            author,
          );
          await tx.recurringInvoice.update({ where: { id: contract.id }, data: { lastInvoiceId: id } });
          return id;
        });
        if (!invoiceId) break;
        result.created.push({ template: contract.name, id: invoiceId, date });
      } catch (error) {
        if (!isLedgerError(error)) throw error;
        result.failed.push({ template: contract.name, message: `${date}: ${error.message}` });
        break;
      }
      date = next;
    }
  }
  return result;
}
