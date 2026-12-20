/**
 * Projects and milestone billing (PRD PRJ-1, AR-3).
 *
 * A project has a contract value split into milestones. Each milestone raises its own
 * draft invoice; the project shows what has been billed against the contract value.
 * Budgets and project P&L come in weeks 9–10.
 */
import type { MilestoneTrigger, ProjectStatus, ProjectType } from "@prisma/client";
import { fromDbDate, toDbDate } from "../../lib/dates.ts";
import { toScaled } from "../../lib/invoice-math.ts";
import { formatPercent, milestoneAmounts, parsePercent, retentionReleaseDate } from "../../lib/milestones.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can } from "../../lib/permissions.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import type { Actor, Db, Tx } from "../ledger/types.ts";
import { createDraftInvoice } from "../sales/invoices.ts";

export const PROJECT_TYPES = [
  "ROOFTOP",
  "ON_GRID",
  "HYBRID",
  "OFF_GRID",
  "BIPV",
  "BESS",
  "UTILITY_SCALE",
  "EV_CHARGING",
  "CONSTRUCTION",
  "OTHER",
] as const;
export const PROJECT_STATUSES = ["PLANNED", "RUNNING", "COMMISSIONED", "CLOSED", "CANCELLED"] as const;
export const MILESTONE_TRIGGERS = ["ADVANCE", "DELIVERY", "COMMISSIONING", "RETENTION", "OTHER"] as const;
export const MAX_MILESTONES = 20;

export type ProjectInput = {
  companyId: string;
  code: string;
  name: string;
  customerId?: string | null;
  type: string;
  status?: string | null;
  capacityKw?: string | null;
  capacityKwh?: string | null;
  district?: string | null;
  siteAddress?: string | null;
  contractValue?: string | null;
  /** Percent of each invoice held back until the defect liability period ends. */
  retentionPercent?: string | null;
  defectLiabilityMonths?: string | null;
  startDate?: string | null;
  commissioningDate?: string | null;
  managerId?: string | null;
  notes?: string | null;
};

export type MilestoneInput = {
  /** Present for a milestone that already exists. */
  id?: string | null;
  name: string;
  trigger: string;
  percent: string;
  dueDate?: string | null;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function optional(value: string | null | undefined, max: number, label: string): string | null {
  const text = value?.trim();
  if (!text) return null;
  if (text.length > max) throw new LedgerError("INVALID_INPUT", `Keep the ${label} under ${max} characters.`);
  return text;
}

function optionalDate(value: string | null | undefined, label: string): string | null {
  const text = value?.trim();
  if (!text) return null;
  if (!ISO_DATE.test(text)) throw new LedgerError("INVALID_INPUT", `Enter the ${label} as a date.`);
  return text;
}

function capacity(value: string | null | undefined, label: string): string | null {
  const text = value?.trim().replace(/,/g, "");
  if (!text) return null;
  let thousandths: bigint;
  try {
    thousandths = toScaled(text, 3, label);
  } catch {
    throw new LedgerError("INVALID_INPUT", `Enter the ${label} as a number, e.g. 125.5.`);
  }
  if (thousandths > 999_999_999_999n) throw new LedgerError("INVALID_INPUT", `The ${label} is too large.`);
  const whole = thousandths / 1000n;
  const fraction = (thousandths % 1000n).toString().padStart(3, "0");
  return `${whole}.${fraction}`;
}

/** Checks and tidies the project form. Exported for unit tests. */
export function cleanProject(input: ProjectInput) {
  const code = input.code.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9/-]{0,19}$/.test(code)) {
    throw new LedgerError("INVALID_INPUT", "Enter a project code of up to 20 letters, digits, - or /, e.g. PRJ-2026-014.");
  }
  const name = input.name.trim();
  if (!name) throw new LedgerError("INVALID_INPUT", "Enter the project name.");
  if (name.length > 200) throw new LedgerError("INVALID_INPUT", "Keep the project name under 200 characters.");
  if (!(PROJECT_TYPES as readonly string[]).includes(input.type)) {
    throw new LedgerError("INVALID_INPUT", "Choose the type of project.");
  }
  const status = input.status?.trim() || "PLANNED";
  if (!(PROJECT_STATUSES as readonly string[]).includes(status)) {
    throw new LedgerError("INVALID_INPUT", "Choose the project status.");
  }

  let contractValue = 0n;
  const contractText = input.contractValue?.trim();
  if (contractText) {
    try {
      contractValue = toPaisa(contractText);
    } catch {
      throw new LedgerError("INVALID_INPUT", "Enter the contract value as an amount, e.g. 12500000.");
    }
    if (contractValue < 0n) throw new LedgerError("INVALID_INPUT", "The contract value cannot be negative.");
  }

  let retentionPercent: string | null = null;
  const retentionText = input.retentionPercent?.trim();
  if (retentionText) {
    try {
      retentionPercent = formatPercent(parsePercent(retentionText, "Retention"));
    } catch (error) {
      throw new LedgerError("INVALID_INPUT", error instanceof RangeError ? error.message : "Check the retention percent.");
    }
  }

  let defectLiabilityMonths: number | null = null;
  const monthsText = input.defectLiabilityMonths?.trim();
  if (monthsText) {
    if (!/^\d{1,3}$/.test(monthsText) || Number(monthsText) > 120) {
      throw new LedgerError("INVALID_INPUT", "Enter the defect liability period in whole months, up to 120.");
    }
    defectLiabilityMonths = Number(monthsText);
  }

  const startDate = optionalDate(input.startDate, "start date");
  const commissioningDate = optionalDate(input.commissioningDate, "commissioning date");
  if (startDate && commissioningDate && commissioningDate < startDate) {
    throw new LedgerError("INVALID_INPUT", "The commissioning date cannot be before the start date.");
  }

  return {
    code,
    name,
    customerId: input.customerId?.trim() || null,
    type: input.type as ProjectType,
    status: status as ProjectStatus,
    capacityKw: capacity(input.capacityKw, "capacity in kW"),
    capacityKwh: capacity(input.capacityKwh, "capacity in kWh"),
    district: optional(input.district, 60, "district"),
    siteAddress: optional(input.siteAddress, 500, "site address"),
    contractValue: fromPaisa(contractValue),
    retentionPercent,
    defectLiabilityMonths,
    startDate,
    commissioningDate,
    managerId: input.managerId?.trim() || null,
    notes: optional(input.notes, 1000, "notes"),
  };
}

function requireDrafting(actor: Actor, message: string): void {
  if (!can(actor.roles, "documents.draft")) throw new LedgerError("NOT_ALLOWED", message);
}

async function checkLinks(tx: Tx, companyId: string, data: ReturnType<typeof cleanProject>) {
  if (data.customerId) {
    const customer = await tx.party.findFirst({ where: { id: data.customerId, companyId, isCustomer: true } });
    if (!customer) throw new LedgerError("INVALID_INPUT", "Choose the customer.");
  }
  if (data.managerId) {
    const manager = await tx.user.findFirst({ where: { id: data.managerId, active: true, roles: { some: { companyId } } } });
    if (!manager) throw new LedgerError("INVALID_INPUT", "Choose an active user as the project manager.");
  }
  const taken = await tx.project.findFirst({ where: { companyId, code: data.code } });
  return taken;
}

function toRow(data: ReturnType<typeof cleanProject>) {
  return {
    ...data,
    startDate: data.startDate ? toDbDate(data.startDate) : null,
    commissioningDate: data.commissioningDate ? toDbDate(data.commissioningDate) : null,
  };
}

export async function createProject(db: Db, input: ProjectInput, actor: Actor): Promise<{ id: string }> {
  requireDrafting(actor, "Your role cannot add projects.");
  const data = cleanProject(input);
  return db.$transaction(async (tx) => {
    const taken = await checkLinks(tx, input.companyId, data);
    if (taken) throw new LedgerError("INVALID_INPUT", `Code ${data.code} is already used by ${taken.name}.`);
    const project = await tx.project.create({ data: { companyId: input.companyId, ...toRow(data) } });
    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "CREATE",
      entity: "project",
      entityId: project.id,
      after: { code: data.code, name: data.name, contractValue: data.contractValue },
    });
    return { id: project.id };
  });
}

/** Recalculates the amounts of milestones that are not invoiced yet. */
async function refreshMilestoneAmounts(tx: Tx, projectId: string, contractValue: string) {
  const milestones = await tx.projectMilestone.findMany({
    where: { projectId },
    orderBy: { sortOrder: "asc" },
    include: { invoice: { select: { subtotal: true, discountTotal: true } } },
  });
  if (milestones.length === 0) return;
  const amounts = milestoneAmounts(
    contractValue,
    milestones.map((m) => ({ percent: m.percent.toString(), invoicedAmount: m.invoice ? m.amount.toString() : null })),
  );
  for (const [i, milestone] of milestones.entries()) {
    if (!milestone.invoice && milestone.amount.toString() !== amounts[i]) {
      await tx.projectMilestone.update({ where: { id: milestone.id }, data: { amount: amounts[i] } });
    }
  }
}

/** Work still in progress on a project stops it closing: it could never post afterwards. */
async function checkReadyToClose(tx: Tx, projectId: string) {
  const [invoices, bills, claims] = await Promise.all([
    tx.invoice.count({ where: { projectId, status: "DRAFT" } }),
    tx.bill.count({ where: { projectId, status: "DRAFT" } }),
    tx.expenseClaim.count({ where: { projectId, status: { in: ["SUBMITTED", "APPROVED"] } } }),
  ]);
  const open = [
    invoices ? `${invoices} draft invoice${invoices === 1 ? "" : "s"}` : "",
    bills ? `${bills} draft bill${bills === 1 ? "" : "s"}` : "",
    claims ? `${claims} expense claim${claims === 1 ? "" : "s"} waiting for approval` : "",
  ].filter(Boolean);
  if (open.length > 0) {
    throw new LedgerError("INVALID_INPUT", `Post or cancel the project's ${open.join(" and ")} before closing it.`);
  }
}

export async function updateProject(db: Db, projectId: string, input: ProjectInput, actor: Actor): Promise<void> {
  requireDrafting(actor, "Your role cannot change projects.");
  const data = cleanProject(input);
  await db.$transaction(async (tx) => {
    const existing = await tx.project.findUnique({ where: { id: projectId } });
    if (!existing || existing.companyId !== input.companyId) throw new LedgerError("NOT_FOUND", "Project not found.");
    const taken = await checkLinks(tx, input.companyId, data);
    if (taken && taken.id !== projectId) {
      throw new LedgerError("INVALID_INPUT", `Code ${data.code} is already used by ${taken.name}.`);
    }
    if (existing.customerId !== data.customerId) {
      const invoiced = await tx.invoice.count({ where: { projectId, status: { not: "CANCELLED" } } });
      if (invoiced > 0) {
        throw new LedgerError("INVALID_INPUT", "This project already has invoices, so its customer cannot change.");
      }
    }
    if ((data.status === "CLOSED" || data.status === "CANCELLED") && existing.status !== data.status) {
      await checkReadyToClose(tx, projectId);
    }
    await tx.project.update({
      where: { id: projectId },
      data: { ...toRow(data), closedAt: data.status === "CLOSED" ? (existing.closedAt ?? new Date()) : null },
    });
    if (existing.contractValue.toString() !== data.contractValue) {
      try {
        await refreshMilestoneAmounts(tx, projectId, data.contractValue);
      } catch (error) {
        throw new LedgerError("INVALID_INPUT", error instanceof RangeError ? error.message : "Check the milestones.");
      }
    }
    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "project",
      entityId: projectId,
      before: { name: existing.name, contractValue: existing.contractValue.toString(), status: existing.status },
      after: { name: data.name, contractValue: data.contractValue, status: data.status },
    });
  });
}

/**
 * Sets how much of the site work is done, 0 to 100. The accounts team can set it on any project;
 * a project manager on the projects they manage.
 */
export async function setProgress(db: Db, projectId: string, companyId: string, percent: string, actor: Actor): Promise<void> {
  if (!/^\d{1,3}$/.test(percent.trim()) || Number(percent) > 100) {
    throw new LedgerError("INVALID_INPUT", "Enter the progress as a whole number from 0 to 100.");
  }
  const progressPercent = Number(percent);
  await db.$transaction(async (tx) => {
    const project = await tx.project.findFirst({ where: { id: projectId, companyId } });
    if (!project) throw new LedgerError("NOT_FOUND", "Project not found.");
    const manages = can(actor.roles, "projects.viewOwn") && project.managerId === actor.id;
    if (!can(actor.roles, "documents.draft") && !manages) throw new LedgerError("NOT_ALLOWED", "Your role cannot update this project's progress.");
    if (project.status !== "PLANNED" && project.status !== "RUNNING") {
      throw new LedgerError("INVALID_STATUS", "Progress can change only while a project is planned or running.");
    }
    await tx.project.update({ where: { id: projectId }, data: { progressPercent } });
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "project",
      entityId: projectId,
      before: { progressPercent: project.progressPercent },
      after: { progressPercent },
    });
  });
}

/**
 * Replaces a project's milestone plan. Milestones that already have an invoice keep
 * their percent and amount and cannot be removed; their name and due date can change.
 */
export async function setMilestones(
  db: Db,
  projectId: string,
  companyId: string,
  input: MilestoneInput[],
  actor: Actor,
): Promise<void> {
  requireDrafting(actor, "Your role cannot change milestones.");
  if (input.length > MAX_MILESTONES) {
    throw new LedgerError("INVALID_INPUT", `A project can have at most ${MAX_MILESTONES} milestones.`);
  }

  await db.$transaction(async (tx) => {
    const project = await tx.project.findUnique({ where: { id: projectId } });
    if (!project || project.companyId !== companyId) throw new LedgerError("NOT_FOUND", "Project not found.");
    const existing = await tx.projectMilestone.findMany({
      where: { projectId },
      include: { invoice: { select: { id: true, number: true } } },
    });
    const byId = new Map(existing.map((m) => [m.id, m]));

    const rows = input.map((m, i) => {
      const label = `Milestone ${i + 1}`;
      const name = m.name.trim();
      if (!name) throw new LedgerError("INVALID_INPUT", `${label}: enter a name, e.g. "30% advance".`);
      if (name.length > 120) throw new LedgerError("INVALID_INPUT", `${label}: keep the name under 120 characters.`);
      if (!(MILESTONE_TRIGGERS as readonly string[]).includes(m.trigger)) {
        throw new LedgerError("INVALID_INPUT", `${label}: choose when it is billed.`);
      }
      const current = m.id ? byId.get(m.id) : undefined;
      if (m.id && !current) throw new LedgerError("INVALID_INPUT", `${label} was not found. Reload the page.`);
      let percent: string;
      try {
        percent = formatPercent(parsePercent(m.percent, label));
      } catch (error) {
        throw new LedgerError("INVALID_INPUT", error instanceof RangeError ? error.message : `${label}: check the percent.`);
      }
      if (current?.invoice && percent !== formatPercent(parsePercent(current.percent.toString()))) {
        throw new LedgerError("INVALID_INPUT", `${label} is already billed on ${current.invoice.number}, so its percent cannot change.`);
      }
      return {
        id: current?.id,
        name,
        trigger: m.trigger as MilestoneTrigger,
        percent,
        dueDate: optionalDate(m.dueDate, `${label} due date`),
        invoicedAmount: current?.invoice ? current.amount.toString() : null,
      };
    });

    const kept = new Set(rows.flatMap((row) => (row.id ? [row.id] : [])));
    const removedInvoiced = existing.find((m) => !kept.has(m.id) && m.invoice);
    if (removedInvoiced) {
      throw new LedgerError(
        "INVALID_INPUT",
        `"${removedInvoiced.name}" is already billed on ${removedInvoiced.invoice?.number}, so it cannot be removed.`,
      );
    }

    let amounts: string[];
    try {
      amounts = milestoneAmounts(project.contractValue.toString(), rows);
    } catch (error) {
      throw new LedgerError("INVALID_INPUT", error instanceof RangeError ? error.message : "Check the milestones.");
    }

    await tx.projectMilestone.deleteMany({ where: { projectId, id: { notIn: [...kept] } } });
    for (const [i, row] of rows.entries()) {
      const data = {
        sortOrder: i + 1,
        name: row.name,
        trigger: row.trigger,
        percent: row.percent,
        amount: amounts[i],
        dueDate: row.dueDate ? toDbDate(row.dueDate) : null,
      };
      if (row.id) await tx.projectMilestone.update({ where: { id: row.id }, data });
      else await tx.projectMilestone.create({ data: { projectId, ...data } });
    }

    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "project_milestones",
      entityId: projectId,
      before: { milestones: existing.map((m) => `${m.name} ${m.percent.toString()}%`) },
      after: { milestones: rows.map((row) => `${row.name} ${row.percent}%`) },
    });
  });
}

/**
 * Raises a draft invoice for a milestone: one line for the milestone amount, EPC project
 * revenue, standard VAT, and the project's retention (none for a retention milestone).
 * The draft can be edited before it is posted.
 */
export async function invoiceMilestone(
  db: Db,
  milestoneId: string,
  companyId: string,
  date: string,
  actor: Actor,
): Promise<{ id: string }> {
  requireDrafting(actor, "Your role cannot create invoices.");
  const milestone = await db.projectMilestone.findUnique({
    where: { id: milestoneId },
    include: { project: true, invoice: { select: { number: true } } },
  });
  if (!milestone || milestone.project.companyId !== companyId) throw new LedgerError("NOT_FOUND", "Milestone not found.");
  if (milestone.invoice) throw new LedgerError("INVALID_STATUS", `This milestone is already on ${milestone.invoice.number}.`);
  const project = milestone.project;
  if (!project.customerId) throw new LedgerError("INVALID_INPUT", "Choose the project's customer before billing it.");
  if (project.status === "CLOSED" || project.status === "CANCELLED") {
    throw new LedgerError("INVALID_STATUS", "This project is closed, so it cannot be billed.");
  }
  if (toPaisa(milestone.amount.toString()) <= 0n) {
    throw new LedgerError("INVALID_INPUT", "Enter the project's contract value before billing its milestones.");
  }

  const [income, vat] = await Promise.all([
    db.account.findFirst({ where: { companyId, code: "4100", active: true, isGroup: false } }),
    db.taxRate.findFirst({
      where: {
        companyId,
        code: "VAT-STD",
        kind: "VAT",
        active: true,
        effectiveFrom: { lte: toDbDate(date) },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: toDbDate(date) } }],
      },
    }),
  ]);
  if (!income) throw new LedgerError("INVALID_ACCOUNT", "Account 4100 EPC project revenue is missing or inactive.");

  return createDraftInvoice(
    db,
    {
      companyId,
      customerId: project.customerId,
      projectId: project.id,
      milestoneId: milestone.id,
      date,
      retentionPercent: milestone.trigger === "RETENTION" ? null : (project.retentionPercent?.toString() ?? null),
      notes: `${project.code} ${project.name}: ${milestone.name} (${formatPercent(parsePercent(milestone.percent.toString()))}% of the contract)`,
      lines: [
        {
          description: `${milestone.name} — ${project.name}`,
          quantity: "1",
          unit: "Job",
          unitPrice: milestone.amount.toString(),
          vatRateId: vat?.id ?? null,
          incomeAccountId: income.id,
        },
      ],
    },
    actor,
  );
}

export async function getProject(db: Db, companyId: string, projectId: string) {
  return db.project.findFirst({
    where: { id: projectId, companyId },
    include: {
      customer: { select: { id: true, name: true } },
      manager: { select: { id: true, name: true } },
      milestones: {
        orderBy: { sortOrder: "asc" },
        include: { invoice: { select: { id: true, number: true, status: true, date: true, total: true } } },
      },
    },
  });
}

/** Billed against the contract value (PRD AR-3): posted invoices of the project, before VAT. */
export async function projectBilling(db: Db, companyId: string, projectId: string) {
  const project = await db.project.findFirst({ where: { id: projectId, companyId }, select: { contractValue: true } });
  if (!project) throw new LedgerError("NOT_FOUND", "Project not found.");
  const sums = await db.invoice.aggregate({
    where: { companyId, projectId, status: "POSTED" },
    _sum: { subtotal: true, discountTotal: true, vatTotal: true, total: true, retentionAmount: true },
  });
  const amount = (value: { toString(): string } | null) => toPaisa(value?.toString() ?? "0");
  const contract = amount(project.contractValue);
  const billed = amount(sums._sum.subtotal) - amount(sums._sum.discountTotal);
  return {
    contractValue: fromPaisa(contract),
    billed: fromPaisa(billed),
    vat: fromPaisa(amount(sums._sum.vatTotal)),
    invoiced: fromPaisa(amount(sums._sum.total)),
    retention: fromPaisa(amount(sums._sum.retentionAmount)),
    unbilled: fromPaisa(contract - billed),
    /** Share of the contract billed, e.g. "37.5"; null without a contract value. */
    billedPercent: contract > 0n ? formatPercent((billed * 10000n) / contract) : null,
  };
}

export function projectDates(project: { commissioningDate: Date | null; defectLiabilityMonths: number | null }) {
  const commissioning = project.commissioningDate ? fromDbDate(project.commissioningDate) : null;
  return { commissioning, retentionDue: retentionReleaseDate(commissioning, project.defectLiabilityMonths) };
}
