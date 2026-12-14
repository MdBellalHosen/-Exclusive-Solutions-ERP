/**
 * Month-end close (PRD: period lock). A locked month accepts no postings.
 * Only an Admin locks or unlocks, and unlocking needs a written reason.
 */
import { fiscalYearFor } from "../../lib/fiscal-year.ts";
import { can } from "../../lib/permissions.ts";
import { ensureFiscalYear } from "../setup/seed-company.ts";
import { writeAudit } from "./audit.ts";
import { LedgerError } from "./errors.ts";
import type { Actor, Db } from "./types.ts";

function requireAdmin(actor: Actor): void {
  if (!can(actor.roles, "periods.lock")) {
    throw new LedgerError("NOT_ALLOWED", "Only an Admin can lock, unlock or add periods.");
  }
}

export async function lockPeriod(db: Db, periodId: string, companyId: string, actor: Actor) {
  requireAdmin(actor);
  await db.$transaction(async (tx) => {
    const period = await tx.fiscalPeriod.findUnique({ where: { id: periodId } });
    if (!period || period.companyId !== companyId) throw new LedgerError("NOT_FOUND", "Period not found.");
    if (period.status === "LOCKED") {
      throw new LedgerError("INVALID_STATUS", `${period.label} is already locked.`);
    }
    await tx.fiscalPeriod.update({
      where: { id: periodId },
      data: { status: "LOCKED", lockedAt: new Date(), lockedById: actor.id, unlockReason: null },
    });
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "LOCK",
      entity: "fiscal_period",
      entityId: periodId,
      after: { label: period.label },
    });
  });
}

export async function unlockPeriod(
  db: Db,
  periodId: string,
  companyId: string,
  actor: Actor,
  reason: string,
) {
  requireAdmin(actor);
  const why = reason.trim();
  if (!why) throw new LedgerError("INVALID_INPUT", "Write why the period is being unlocked.");

  await db.$transaction(async (tx) => {
    const period = await tx.fiscalPeriod.findUnique({ where: { id: periodId } });
    if (!period || period.companyId !== companyId) throw new LedgerError("NOT_FOUND", "Period not found.");
    if (period.status !== "LOCKED") throw new LedgerError("INVALID_STATUS", `${period.label} is not locked.`);

    await tx.fiscalPeriod.update({
      where: { id: periodId },
      data: { status: "OPEN", unlockReason: why },
    });
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "UNLOCK",
      entity: "fiscal_period",
      entityId: periodId,
      reason: why,
      after: { label: period.label },
    });
  });
}

/** Adds the fiscal year that contains `date` (for example the next year), with its 12 months. */
export async function addFiscalYear(db: Db, companyId: string, date: string, actor: Actor) {
  requireAdmin(actor);
  return db.$transaction(async (tx) => {
    const company = await tx.company.findUnique({ where: { id: companyId } });
    if (!company) throw new LedgerError("NOT_FOUND", "Company not found.");

    const fy = fiscalYearFor(date, company.fiscalYearStartMonth);
    const existing = await tx.fiscalYear.findUnique({
      where: { companyId_code: { companyId, code: fy.code } },
    });
    if (existing) throw new LedgerError("INVALID_INPUT", `Fiscal year ${fy.label} already exists.`);

    const year = await ensureFiscalYear(tx, companyId, fy);
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "CREATE",
      entity: "fiscal_year",
      entityId: year.id,
      after: { label: fy.label },
    });
    return year;
  });
}
