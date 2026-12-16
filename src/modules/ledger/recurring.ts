/**
 * Recurring monthly vouchers (PRD VCH-8), such as rent and depreciation. A template is made from a
 * voucher already entered once; each month it becomes a draft voucher dated on its day, which is
 * checked and posted through the usual approval. Nothing posts by itself.
 */
import type { Prisma } from "@prisma/client";
import { fromDbDate, toDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can, isRole } from "../../lib/permissions.ts";
import { firstOnOrAfter, nextMonth } from "../../lib/recurring.ts";
import { writeAudit } from "./audit.ts";
import { isLedgerError, LedgerError } from "./errors.ts";
import { MANUAL_VOUCHER_TYPES, type Actor, type Db, type ManualVoucherType, type VoucherLineInput } from "./types.ts";
import { createDraftVoucherInTx } from "./vouchers.ts";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Reference on every draft made from a template. */
export const RECURRING_REFERENCE_PREFIX = "Recurring: ";

function requireDrafting(actor: Actor) {
  if (!can(actor.roles, "documents.draft")) throw new LedgerError("NOT_ALLOWED", "Your role cannot set up recurring vouchers.");
}

export async function createRecurringFromVoucher(
  db: Db,
  input: { companyId: string; voucherId: string; name: string; dayOfMonth: number; startDate: string; endDate?: string | null },
  actor: Actor,
): Promise<{ id: string; nextDate: string }> {
  requireDrafting(actor);
  const name = input.name.trim();
  if (!name || name.length > 80) throw new LedgerError("INVALID_INPUT", "Give it a short name, e.g. Office rent.");
  if (!Number.isInteger(input.dayOfMonth) || input.dayOfMonth < 1 || input.dayOfMonth > 31) {
    throw new LedgerError("INVALID_INPUT", "Choose a day of the month from 1 to 31.");
  }
  if (!ISO.test(input.startDate)) throw new LedgerError("INVALID_INPUT", "Choose when it starts.");
  const end = input.endDate?.trim() || null;
  if (end && !ISO.test(end)) throw new LedgerError("INVALID_INPUT", "Enter the end date as a date, or leave it empty.");
  const nextDate = firstOnOrAfter(input.startDate, input.dayOfMonth);
  if (end && end < nextDate) throw new LedgerError("INVALID_INPUT", "It ends before it would first run.");

  return db.$transaction(async (tx) => {
    const voucher = await tx.voucher.findFirst({
      where: { id: input.voucherId, companyId: input.companyId },
      include: { lines: { orderBy: { lineNo: "asc" } } },
    });
    if (!voucher) throw new LedgerError("NOT_FOUND", "Voucher not found.");
    if (!(MANUAL_VOUCHER_TYPES as readonly string[]).includes(voucher.type)) {
      throw new LedgerError("INVALID_INPUT", "Only payment, receipt, journal and contra vouchers can repeat.");
    }
    if (voucher.lines.some((l) => l.currency && l.currency !== "BDT")) {
      throw new LedgerError("INVALID_INPUT", "A voucher with foreign-currency lines cannot repeat; its rate changes every month.");
    }
    const lines: VoucherLineInput[] = voucher.lines.map((l) => ({
      accountId: l.accountId,
      debit: l.debit.toString(),
      credit: l.credit.toString(),
      partyId: l.partyId,
      projectId: l.projectId,
      narration: l.narration,
    }));
    const template = await tx.recurringVoucher.create({
      data: {
        companyId: input.companyId,
        name,
        type: voucher.type,
        narration: voucher.narration,
        lines: lines as unknown as Prisma.InputJsonValue,
        dayOfMonth: input.dayOfMonth,
        nextDate: toDbDate(nextDate),
        endDate: end ? toDbDate(end) : null,
        createdById: actor.id,
      },
    });
    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "CREATE",
      entity: "recurring_voucher",
      entityId: template.id,
      after: { name, from: voucher.number, dayOfMonth: input.dayOfMonth, nextDate, endDate: end },
    });
    return { id: template.id, nextDate };
  });
}

export async function setRecurringActive(db: Db, id: string, companyId: string, active: boolean, actor: Actor): Promise<void> {
  requireDrafting(actor);
  await db.$transaction(async (tx) => {
    const template = await tx.recurringVoucher.findFirst({ where: { id, companyId } });
    if (!template) throw new LedgerError("NOT_FOUND", "Recurring voucher not found.");
    await tx.recurringVoucher.update({ where: { id }, data: { active } });
    await writeAudit(tx, { companyId, userId: actor.id, action: "UPDATE", entity: "recurring_voucher", entityId: id, before: { active: template.active }, after: { active } });
  });
}

export async function listRecurring(db: Db, companyId: string) {
  const templates = await db.recurringVoucher.findMany({
    where: { companyId },
    orderBy: [{ active: "desc" }, { nextDate: "asc" }],
    include: { createdBy: { select: { name: true } } },
  });
  return templates.map((t) => {
    const lines = t.lines as unknown as VoucherLineInput[];
    const amount = lines.reduce((sum, l) => sum + toPaisa(String(l.debit ?? "0") || "0"), 0n);
    return {
      id: t.id,
      name: t.name,
      type: t.type,
      amount: fromPaisa(amount),
      dayOfMonth: t.dayOfMonth,
      nextDate: fromDbDate(t.nextDate),
      endDate: t.endDate ? fromDbDate(t.endDate) : null,
      active: t.active,
      lastVoucherId: t.lastVoucherId,
      createdBy: t.createdBy.name,
    };
  });
}

/** Templates with a draft due on or before `today`. */
export function dueRecurringCount(db: Db, companyId: string, today: string) {
  return db.recurringVoucher.count({ where: { companyId, active: true, nextDate: { lte: toDbDate(today) } } });
}

/** The person who set a template up, as the author of its drafts, while they are active and may still draft. */
export async function templateAuthor(db: Db, companyId: string, userId: string): Promise<Actor | null> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, active: true, roles: { where: { companyId }, select: { role: true } } } });
  const roles = (user?.roles ?? []).map((r) => r.role).filter(isRole);
  if (!user?.active || !can(roles, "documents.draft")) return null;
  return { id: user.id, roles };
}

export type GenerateResult = {
  created: { template: string; id: string; date: string }[];
  failed: { template: string; message: string }[];
};

/**
 * Makes the draft vouchers that are due, catching up any missed months. Each template's next date
 * moves on in the same transaction as its draft, so two runs at once cannot make the same draft twice.
 * Without an actor (the nightly run), each template is drafted as the person who set it up.
 */
export async function generateDueVouchers(db: Db, companyId: string, today: string, actor?: Actor): Promise<GenerateResult> {
  if (actor) requireDrafting(actor);
  const result: GenerateResult = { created: [], failed: [] };
  const due = await db.recurringVoucher.findMany({
    where: { companyId, active: true, nextDate: { lte: toDbDate(today) } },
    orderBy: { nextDate: "asc" },
  });
  for (const template of due) {
    const author = actor ?? (await templateAuthor(db, companyId, template.createdById));
    if (!author) {
      result.failed.push({ template: template.name, message: "The person who set it up can no longer make vouchers. Someone else should set it up again." });
      continue;
    }
    let date = fromDbDate(template.nextDate);
    const end = template.endDate ? fromDbDate(template.endDate) : null;
    while (date <= today && (!end || date <= end)) {
      const next = nextMonth(date, template.dayOfMonth);
      try {
        const voucherId = await db.$transaction(async (tx) => {
          const moved = await tx.recurringVoucher.updateMany({
            where: { id: template.id, nextDate: toDbDate(date), active: true },
            data: { nextDate: toDbDate(next), ...(end && next > end ? { active: false } : {}) },
          });
          if (moved.count === 0) return null;
          const { id } = await createDraftVoucherInTx(
            tx,
            {
              companyId,
              type: template.type as ManualVoucherType,
              date,
              narration: template.narration ? `${template.narration} (${date.slice(0, 7)})` : `${template.name} (${date.slice(0, 7)})`,
              reference: `${RECURRING_REFERENCE_PREFIX}${template.name}`.slice(0, 80),
              lines: template.lines as unknown as VoucherLineInput[],
            },
            author,
          );
          await tx.recurringVoucher.update({ where: { id: template.id }, data: { lastVoucherId: id } });
          return id;
        });
        if (!voucherId) break;
        result.created.push({ template: template.name, id: voucherId, date });
      } catch (error) {
        if (!isLedgerError(error)) throw error;
        result.failed.push({ template: template.name, message: `${date}: ${error.message}` });
        break;
      }
      date = next;
    }
  }
  return result;
}
