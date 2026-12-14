/**
 * Tax rates (PRD TAX-1): VAT, VDS, TDS and AIT rates with effective dates. No rate is written
 * into code. When a notification changes a rate, add a new row for the same code from the new
 * date; the row before it is ended the day before, so old documents keep their old rate.
 */
import type { TaxKind } from "@prisma/client";
import { toScaled } from "../../lib/invoice-math.ts";
import { fromDbDate, toDbDate } from "../../lib/dates.ts";
import { can } from "../../lib/permissions.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import type { Actor, Db } from "../ledger/types.ts";

export const TAX_KINDS = ["VAT", "VDS", "TDS", "AIT"] as const;

export type TaxRateInput = {
  companyId: string;
  code: string;
  name: string;
  kind: string;
  /** Percent, e.g. "7.5". */
  rate: string;
  effectiveFrom: string;
  description?: string | null;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function requireSettings(actor: Actor) {
  if (!can(actor.roles, "settings.manage")) throw new LedgerError("NOT_ALLOWED", "Only an Admin can change tax rates.");
}

/** "7.5" → "7.5000"; refuses anything outside 0–100 or with more than 4 decimals. */
export function cleanRate(value: string): string {
  let tenThousandths: bigint;
  try {
    tenThousandths = toScaled(value.trim(), 4, "Rate");
  } catch {
    throw new LedgerError("INVALID_INPUT", "Enter the rate as a percent, e.g. 7.5.");
  }
  if (tenThousandths > 1_000_000n) throw new LedgerError("INVALID_INPUT", "A rate cannot be more than 100%.");
  return `${tenThousandths / 10000n}.${(tenThousandths % 10000n).toString().padStart(4, "0")}`;
}

function dayBefore(isoDate: string): string {
  const day = new Date(`${isoDate}T00:00:00.000Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

export async function addTaxRate(db: Db, input: TaxRateInput, actor: Actor): Promise<{ id: string }> {
  requireSettings(actor);
  const code = input.code.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9.-]{1,29}$/.test(code)) {
    throw new LedgerError("INVALID_INPUT", "Enter a code of letters, digits, dots and hyphens, e.g. VDS-S004.");
  }
  const name = input.name.trim();
  if (!name || name.length > 120) throw new LedgerError("INVALID_INPUT", "Enter a name of up to 120 characters.");
  if (!(TAX_KINDS as readonly string[]).includes(input.kind)) throw new LedgerError("INVALID_INPUT", "Choose the kind of tax.");
  const rate = cleanRate(input.rate);
  if (!ISO_DATE.test(input.effectiveFrom)) throw new LedgerError("INVALID_INPUT", "Choose the date the rate starts.");
  const description = input.description?.trim() || null;
  if (description && description.length > 500) throw new LedgerError("INVALID_INPUT", "Keep the note under 500 characters.");

  return db.$transaction(async (tx) => {
    const sameCode = await tx.taxRate.findMany({ where: { companyId: input.companyId, code }, orderBy: { effectiveFrom: "asc" } });
    if (sameCode.some((row) => row.kind !== input.kind)) {
      throw new LedgerError("INVALID_INPUT", `${code} is already used for ${sameCode[0].kind}. Choose another code.`);
    }
    if (sameCode.some((row) => fromDbDate(row.effectiveFrom) >= input.effectiveFrom)) {
      throw new LedgerError("INVALID_INPUT", `${code} already has a rate from that date or later. A new rate must start after it.`);
    }
    const open = sameCode.filter((row) => !row.effectiveTo || fromDbDate(row.effectiveTo) >= input.effectiveFrom);
    for (const row of open) {
      await tx.taxRate.update({ where: { id: row.id }, data: { effectiveTo: toDbDate(dayBefore(input.effectiveFrom)) } });
    }
    const created = await tx.taxRate.create({
      data: {
        companyId: input.companyId,
        code,
        name,
        kind: input.kind as TaxKind,
        rate,
        effectiveFrom: toDbDate(input.effectiveFrom),
        description,
      },
    });
    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "CREATE",
      entity: "tax_rate",
      entityId: created.id,
      after: { code, kind: input.kind, rate, effectiveFrom: input.effectiveFrom, ended: open.map((row) => row.id) },
    });
    return { id: created.id };
  });
}

/** Stops a rate from a date on: the last day it applies. */
export async function endTaxRate(db: Db, taxRateId: string, companyId: string, lastDay: string, actor: Actor): Promise<void> {
  requireSettings(actor);
  if (!ISO_DATE.test(lastDay)) throw new LedgerError("INVALID_INPUT", "Choose the last day the rate applies.");
  await db.$transaction(async (tx) => {
    const row = await tx.taxRate.findUnique({ where: { id: taxRateId } });
    if (!row || row.companyId !== companyId) throw new LedgerError("NOT_FOUND", "Tax rate not found.");
    if (lastDay < fromDbDate(row.effectiveFrom)) {
      throw new LedgerError("INVALID_INPUT", "The last day cannot be before the rate starts.");
    }
    await tx.taxRate.update({ where: { id: taxRateId }, data: { effectiveTo: toDbDate(lastDay) } });
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "tax_rate",
      entityId: taxRateId,
      before: { effectiveTo: row.effectiveTo ? fromDbDate(row.effectiveTo) : null },
      after: { effectiveTo: lastDay },
    });
  });
}

export async function listTaxRates(db: Db, companyId: string) {
  return db.taxRate.findMany({
    where: { companyId },
    orderBy: [{ kind: "asc" }, { code: "asc" }, { effectiveFrom: "desc" }],
  });
}

/** The rate for a code on a date, or null when none is in effect. */
export async function rateInEffect(db: Pick<Db, "taxRate">, companyId: string, code: string, date: string) {
  const day = toDbDate(date);
  return db.taxRate.findFirst({
    where: {
      companyId,
      code,
      active: true,
      effectiveFrom: { lte: day },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: day } }],
    },
    orderBy: { effectiveFrom: "desc" },
  });
}
