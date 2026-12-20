/**
 * Project cost heads, budgets and margins (PRD PRJ-3, PRJ-4). Pure helpers, in paisa.
 */
import { fromPaisa, toPaisa, type AmountInput } from "./money.ts";

/** Matches the CostHead enum in prisma/schema.prisma. */
export const COST_HEADS = ["EQUIPMENT", "STRUCTURE", "CABLING", "LABOUR", "TRANSPORT", "OTHER"] as const;
export type CostHeadName = (typeof COST_HEADS)[number];

export const COST_HEAD_LABELS: Record<CostHeadName, string> = {
  EQUIPMENT: "Equipment (panels, inverters, batteries)",
  STRUCTURE: "Mounting structure",
  CABLING: "Cabling and accessories",
  LABOUR: "Labour and subcontractors",
  TRANSPORT: "Transport",
  OTHER: "Other site costs",
};

export function isCostHead(value: string): value is CostHeadName {
  return (COST_HEADS as readonly string[]).includes(value);
}

/**
 * A percentage with one decimal, e.g. "18.4" or "-3.0"; null when the base is zero.
 * Rounded half away from zero.
 */
export function percentOf(part: bigint, whole: bigint): string | null {
  if (whole === 0n) return null;
  const negative = part < 0n !== whole < 0n && part !== 0n;
  const a = part < 0n ? -part : part;
  const b = whole < 0n ? -whole : whole;
  const tenths = (a * 1000n + b / 2n) / b;
  return `${negative && tenths > 0n ? "-" : ""}${tenths / 10n}.${tenths % 10n}`;
}

/** How far a project has come: a commissioned or closed one is done, whatever was last entered. */
export function projectProgress(project: { status: string; progressPercent: number }): number {
  return project.status === "COMMISSIONED" || project.status === "CLOSED" ? 100 : project.progressPercent;
}

export type BudgetLine = { head: CostHeadName; budget: string; actual: string; remaining: string; usedPercent: string | null; over: boolean };

/** Budget against actual cost for every head that has either, in the fixed head order. */
export function budgetVsActual(
  budgets: Partial<Record<CostHeadName, AmountInput>>,
  actuals: Partial<Record<CostHeadName, AmountInput>>,
): { lines: BudgetLine[]; budget: string; actual: string; remaining: string; usedPercent: string | null } {
  let totalBudget = 0n;
  let totalActual = 0n;
  const lines: BudgetLine[] = [];
  for (const head of COST_HEADS) {
    const budget = toPaisa(budgets[head] ?? "0");
    const actual = toPaisa(actuals[head] ?? "0");
    if (budget === 0n && actual === 0n) continue;
    totalBudget += budget;
    totalActual += actual;
    lines.push({
      head,
      budget: fromPaisa(budget),
      actual: fromPaisa(actual),
      remaining: fromPaisa(budget - actual),
      usedPercent: percentOf(actual, budget),
      over: actual > budget,
    });
  }
  return {
    lines,
    budget: fromPaisa(totalBudget),
    actual: fromPaisa(totalActual),
    remaining: fromPaisa(totalBudget - totalActual),
    usedPercent: percentOf(totalActual, totalBudget),
  };
}

/** Revenue less cost, and that as a share of revenue. */
export function margin(revenue: bigint, cost: bigint): { margin: string; marginPercent: string | null } {
  return { margin: fromPaisa(revenue - cost), marginPercent: percentOf(revenue - cost, revenue) };
}
