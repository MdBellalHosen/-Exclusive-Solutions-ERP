/**
 * Project budgets and profit (PRD PRJ-3, PRJ-4, PRJ-5), read from posted ledger entries tagged
 * with the project.
 *
 * Revenue: income accounts, credit less debit (credit notes reduce it).
 * Cost: expense accounts, debit less credit, in the budget head of each account.
 * Received: receivable and retention settled by the customer (receipts, advance set-offs and their
 *   reversals, including tax the customer deducted at source).
 * Paid: project bills paid to suppliers (including VDS and TDS withheld for the government), and
 *   project costs paid straight from cash, bank or a wallet, or by staff against their advances.
 */
import type { CostHead, Prisma, ProjectStatus } from "@prisma/client";
import { toDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can } from "../../lib/permissions.ts";
import { budgetVsActual, COST_HEADS, isCostHead, margin, percentOf, projectProgress, type CostHeadName } from "../../lib/project-costing.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import type { Actor, Db, Tx } from "../ledger/types.ts";
import { settledByInvoice } from "../sales/receivables.ts";

const ACTIVE_STATUSES = ["PLANNED", "RUNNING", "COMMISSIONED"] as const;

const paisa = (value: { toString(): string } | null | undefined) => toPaisa(value?.toString() ?? "0");

/** Sets a project's budget per head. An empty or zero amount removes that head's budget. */
export async function setProjectBudget(
  db: Db,
  input: { companyId: string; projectId: string; budgets: Partial<Record<string, string>> },
  actor: Actor,
): Promise<void> {
  if (!can(actor.roles, "documents.draft")) throw new LedgerError("NOT_ALLOWED", "Your role cannot change project budgets.");
  const rows: { head: CostHeadName; amount: bigint }[] = [];
  for (const [head, raw] of Object.entries(input.budgets)) {
    if (!isCostHead(head)) throw new LedgerError("INVALID_INPUT", "Unknown budget head.");
    const text = (raw ?? "").trim().replace(/,/g, "");
    let amount = 0n;
    if (text) {
      try {
        amount = toPaisa(text);
      } catch {
        throw new LedgerError("INVALID_INPUT", "Enter each budget as an amount in Taka.");
      }
    }
    if (amount < 0n) throw new LedgerError("INVALID_INPUT", "A budget cannot be negative.");
    rows.push({ head, amount });
  }

  await db.$transaction(async (tx) => {
    const project = await tx.project.findFirst({ where: { id: input.projectId, companyId: input.companyId }, include: { budgets: true } });
    if (!project) throw new LedgerError("NOT_FOUND", "Project not found.");
    const before = Object.fromEntries(project.budgets.map((b) => [b.costHead, b.amount.toString()]));
    for (const { head, amount } of rows) {
      if (amount === 0n) {
        await tx.projectBudget.deleteMany({ where: { projectId: project.id, costHead: head } });
      } else {
        await tx.projectBudget.upsert({
          where: { projectId_costHead: { projectId: project.id, costHead: head } },
          update: { amount: fromPaisa(amount) },
          create: { projectId: project.id, costHead: head, amount: fromPaisa(amount) },
        });
      }
    }
    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "project_budget",
      entityId: project.id,
      before,
      after: Object.fromEntries(rows.map((r) => [r.head, fromPaisa(r.amount)])),
    });
  });
}

type Period = { from?: string | null; to?: string | null };

function dateFilter(period: Period): Prisma.DateTimeFilter | undefined {
  if (!period.from && !period.to) return undefined;
  return { ...(period.from ? { gte: toDbDate(period.from) } : {}), ...(period.to ? { lte: toDbDate(period.to) } : {}) };
}

/** Revenue, cost by head, received and paid for each of the given projects. */
async function projectFigures(db: Db | Tx, companyId: string, projectIds: string[], period: Period = {}) {
  const date = dateFilter(period);
  const tagged = { companyId, projectId: { in: projectIds }, ...(date ? { date } : {}) };
  const [byAccount, accounts, received, paidToSuppliers, paidDirect] = await Promise.all([
    db.ledgerEntry.groupBy({ by: ["projectId", "accountId"], where: tagged, _sum: { debit: true, credit: true } }),
    db.account.findMany({
      where: { companyId, OR: [{ type: { in: ["INCOME", "EXPENSE"] } }, { isReceivable: true }, { isPayable: true }] },
      select: { id: true, type: true, costHead: true, isReceivable: true, isPayable: true },
    }),
    // Settled by the customer: everything on receivable accounts except the invoices and credit notes themselves.
    db.ledgerEntry.groupBy({
      by: ["projectId"],
      where: { ...tagged, account: { isReceivable: true }, voucher: { type: { notIn: ["SALES", "CREDIT_NOTE"] } } },
      _sum: { debit: true, credit: true },
    }),
    // Paid to suppliers: everything on payable accounts except the bills and debit notes themselves.
    db.ledgerEntry.groupBy({
      by: ["projectId"],
      where: { ...tagged, account: { isPayable: true }, voucher: { type: { notIn: ["PURCHASE", "DEBIT_NOTE"] } } },
      _sum: { debit: true, credit: true },
    }),
    // Costs paid on the spot: payment vouchers, expense claims, and reversals of either.
    db.ledgerEntry.groupBy({
      by: ["projectId"],
      where: {
        ...tagged,
        account: { type: "EXPENSE" },
        voucher: {
          OR: [
            { type: "PAYMENT" },
            { expenseClaim: { isNot: null } },
            { reversalOf: { type: "PAYMENT" } },
            { reversalOf: { expenseClaim: { isNot: null } } },
          ],
        },
      },
      _sum: { debit: true, credit: true },
    }),
  ]);
  const accountById = new Map(accounts.map((a) => [a.id, a]));

  const figures = new Map<string, { revenue: bigint; cost: bigint; byHead: Record<CostHeadName, bigint>; received: bigint; paid: bigint }>();
  const of = (projectId: string) => {
    let f = figures.get(projectId);
    if (!f) {
      f = { revenue: 0n, cost: 0n, byHead: Object.fromEntries(COST_HEADS.map((h) => [h, 0n])) as Record<CostHeadName, bigint>, received: 0n, paid: 0n };
      figures.set(projectId, f);
    }
    return f;
  };
  for (const id of projectIds) of(id);
  for (const row of byAccount) {
    const account = accountById.get(row.accountId);
    if (!row.projectId || !account) continue;
    const net = paisa(row._sum.debit) - paisa(row._sum.credit);
    const f = of(row.projectId);
    if (account.type === "INCOME") f.revenue -= net;
    if (account.type === "EXPENSE") {
      f.cost += net;
      f.byHead[(account.costHead ?? "OTHER") as CostHeadName] += net;
    }
  }
  for (const row of received) if (row.projectId) of(row.projectId).received += paisa(row._sum.credit) - paisa(row._sum.debit);
  for (const row of paidToSuppliers) if (row.projectId) of(row.projectId).paid += paisa(row._sum.debit) - paisa(row._sum.credit);
  for (const row of paidDirect) if (row.projectId) of(row.projectId).paid += paisa(row._sum.debit) - paisa(row._sum.credit);
  return figures;
}

/** What the customer owes on the project's posted invoices past their due date, and retention still held. */
async function receivableStatus(db: Db | Tx, companyId: string, projectIds: string[], today: string) {
  const invoices = await db.invoice.findMany({
    where: { companyId, projectId: { in: projectIds }, status: "POSTED" },
    select: { id: true, projectId: true, dueDate: true, total: true, retentionAmount: true },
  });
  const settled = await settledByInvoice(db, invoices.map((i) => i.id));
  const out = new Map<string, { owed: bigint; overdue: bigint }>();
  for (const invoice of invoices) {
    if (!invoice.projectId) continue;
    const open = paisa(invoice.total) - paisa(invoice.retentionAmount) - (settled.get(invoice.id) ?? 0n);
    if (open <= 0n) continue;
    const row = out.get(invoice.projectId) ?? { owed: 0n, overdue: 0n };
    row.owed += open;
    if (invoice.dueDate && invoice.dueDate < toDbDate(today)) row.overdue += open;
    out.set(invoice.projectId, row);
  }
  return out;
}

/** A project's profit and loss, budget against actual, and cash in against cash out. */
export async function projectPnl(db: Db, companyId: string, projectId: string, options: Period & { today: string }) {
  const project = await db.project.findFirst({ where: { id: projectId, companyId }, include: { budgets: true } });
  if (!project) throw new LedgerError("NOT_FOUND", "Project not found.");
  const [figures, receivables] = await Promise.all([
    projectFigures(db, companyId, [projectId], options),
    receivableStatus(db, companyId, [projectId], options.today),
  ]);
  const f = figures.get(projectId)!;
  const budgets = Object.fromEntries(project.budgets.map((b) => [b.costHead, b.amount.toString()]));
  const actuals = Object.fromEntries(COST_HEADS.map((h) => [h, fromPaisa(f.byHead[h])]));
  const contract = paisa(project.contractValue);
  const totalBudget = project.budgets.reduce((sum, b) => sum + paisa(b.amount), 0n);
  const status = receivables.get(projectId) ?? { owed: 0n, overdue: 0n };
  return {
    revenue: fromPaisa(f.revenue),
    cost: fromPaisa(f.cost),
    ...margin(f.revenue, f.cost),
    /** Margin the budget allows on the full contract: contract value less total budget. */
    budgetedMarginPercent: totalBudget > 0n ? percentOf(contract - totalBudget, contract) : null,
    budget: budgetVsActual(budgets, actuals),
    received: fromPaisa(f.received),
    paid: fromPaisa(f.paid),
    netCash: fromPaisa(f.received - f.paid),
    owed: fromPaisa(status.owed),
    overdue: fromPaisa(status.overdue),
  };
}

export type ProjectSort = "margin" | "overdue" | "progress";

/** Running projects first, then planned and finished ones. */
const STATUS_ORDER = ["RUNNING", "PLANNED", "COMMISSIONED", "CLOSED", "CANCELLED"];

/** Projects not yet closed, with their margin and overdue receivable (PRD PRJ-5). */
export function runningProjects(db: Db, companyId: string, options: { today: string; sort?: ProjectSort; managerId?: string }) {
  return projectsWithFigures(db, companyId, { ...options, statuses: ACTIVE_STATUSES });
}

/**
 * Projects of every status, or of the given ones, with their progress, margin and overdue receivable.
 * Sorted by lowest margin first, by most overdue first, or by status and then the most finished first.
 */
export async function projectsWithFigures(
  db: Db,
  companyId: string,
  options: { today: string; sort?: ProjectSort; managerId?: string; statuses?: readonly ProjectStatus[] },
) {
  const projects = await db.project.findMany({
    where: { companyId, ...(options.statuses ? { status: { in: [...options.statuses] } } : {}), ...(options.managerId ? { managerId: options.managerId } : {}) },
    select: { id: true, code: true, name: true, type: true, status: true, progressPercent: true, capacityKw: true, capacityKwh: true, district: true, contractValue: true, customer: { select: { name: true } }, budgets: { select: { amount: true } } },
  });
  if (projects.length === 0) return [];
  const ids = projects.map((p) => p.id);
  const [figures, receivables] = await Promise.all([
    projectFigures(db, companyId, ids),
    receivableStatus(db, companyId, ids, options.today),
  ]);
  const keyed = projects.map((project) => {
    const f = figures.get(project.id)!;
    const status = receivables.get(project.id) ?? { owed: 0n, overdue: 0n };
    const budget = project.budgets.reduce((sum, b) => sum + paisa(b.amount), 0n);
    const m = margin(f.revenue, f.cost);
    const row = {
      id: project.id,
      code: project.code,
      name: project.name,
      status: project.status,
      type: project.type,
      progress: projectProgress(project),
      capacityKw: project.capacityKw === null ? null : Number(project.capacityKw),
      capacityKwh: project.capacityKwh === null ? null : Number(project.capacityKwh),
      district: project.district,
      customer: project.customer?.name ?? null,
      contractValue: project.contractValue.toString(),
      revenue: fromPaisa(f.revenue),
      cost: fromPaisa(f.cost),
      ...m,
      budget: fromPaisa(budget),
      budgetUsedPercent: percentOf(f.cost, budget),
      overdue: fromPaisa(status.overdue),
      owed: fromPaisa(status.owed),
    };
    // Margin in thousandths of a percent; cost with no revenue yet sorts as the worst margin.
    const marginKey = f.revenue > 0n ? ((f.revenue - f.cost) * 100000n) / f.revenue : f.cost > 0n ? -100000000n : 0n;
    return { row, marginKey, overdueKey: status.overdue };
  });
  keyed.sort((a, b) => {
    if (options.sort === "progress") {
      return STATUS_ORDER.indexOf(a.row.status) - STATUS_ORDER.indexOf(b.row.status) || b.row.progress - a.row.progress || a.row.code.localeCompare(b.row.code);
    }
    const [x, y] = options.sort === "overdue" ? [b.overdueKey, a.overdueKey] : [a.marginKey, b.marginKey];
    return x === y ? a.row.code.localeCompare(b.row.code) : x < y ? -1 : 1;
  });
  return keyed.map((k) => k.row);
}

/** The budget heads of a project, in head order, for the budget form. */
export function budgetFormValues(budgets: { costHead: CostHead; amount: { toString(): string } }[]) {
  return Object.fromEntries(COST_HEADS.map((head) => [head, budgets.find((b) => b.costHead === head)?.amount.toString() ?? ""]));
}
