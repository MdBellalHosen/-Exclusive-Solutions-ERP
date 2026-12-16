/**
 * Home dashboard figures (PRD "Reports and dashboard"): today's cash, bank and wallet balances;
 * receivables and payables due in the next 7 days; this month's income against expenses; and the
 * running projects with the lowest margin.
 */
import { toDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { addDays } from "../../lib/report-periods.ts";
import { listMoneyAccounts } from "../banking/books.ts";
import type { Db } from "../ledger/types.ts";
import { runningProjects } from "../projects/costing.ts";
import { settledByBill } from "../purchases/payables.ts";
import { settledByInvoice } from "../sales/receivables.ts";
import { profitAndLoss } from "./statements.ts";

const paisa = (value: { toString(): string } | null | undefined) => toPaisa(value?.toString() ?? "0");

export type DueItem = { id: string; number: string; party: string; dueDate: Date; amount: string; overdue: boolean };

/** Open amounts split into overdue and due within `days`, with the items, soonest first. */
function dueSummary(items: { id: string; number: string; party: string; dueDate: Date; open: bigint }[], today: string, days: number) {
  const start = toDbDate(today);
  const end = toDbDate(addDays(today, days));
  let overdue = 0n;
  let dueSoon = 0n;
  const list: DueItem[] = [];
  for (const item of items) {
    if (item.open <= 0n || item.dueDate > end) continue;
    const late = item.dueDate < start;
    if (late) overdue += item.open;
    else dueSoon += item.open;
    list.push({ id: item.id, number: item.number, party: item.party, dueDate: item.dueDate, amount: fromPaisa(item.open), overdue: late });
  }
  list.sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
  return { overdue: fromPaisa(overdue), dueSoon: fromPaisa(dueSoon), items: list };
}

/** Invoices the customer has not paid (retention apart), by due date, or invoice date when none. */
export async function receivablesDue(db: Db, companyId: string, today: string, days = 7) {
  const invoices = await db.invoice.findMany({
    where: { companyId, status: "POSTED" },
    select: { id: true, number: true, date: true, dueDate: true, total: true, retentionAmount: true, customer: { select: { name: true } } },
  });
  const settled = await settledByInvoice(db, invoices.map((i) => i.id));
  return dueSummary(
    invoices.map((i) => ({
      id: i.id,
      number: i.number,
      party: i.customer.name,
      dueDate: i.dueDate ?? i.date,
      open: paisa(i.total) - paisa(i.retentionAmount) - (settled.get(i.id) ?? 0n),
    })),
    today,
    days,
  );
}

/** Bills we have not paid, by due date, or bill date when none. */
export async function payablesDue(db: Db, companyId: string, today: string, days = 7) {
  const bills = await db.bill.findMany({
    where: { companyId, status: "POSTED" },
    select: { id: true, number: true, date: true, dueDate: true, total: true, supplier: { select: { name: true } } },
  });
  const settled = await settledByBill(db, bills.map((b) => b.id));
  return dueSummary(
    bills.map((b) => ({
      id: b.id,
      number: b.number,
      party: b.supplier.name,
      dueDate: b.dueDate ?? b.date,
      open: paisa(b.total) - (settled.get(b.id)?.bdt ?? 0n),
    })),
    today,
    days,
  );
}

export async function dashboard(db: Db, companyId: string, today: string) {
  const monthStart = `${today.slice(0, 7)}-01`;
  const [money, receivables, payables, month, projects] = await Promise.all([
    listMoneyAccounts(db, companyId, today),
    receivablesDue(db, companyId, today),
    payablesDue(db, companyId, today),
    profitAndLoss(db, companyId, { from: monthStart, to: today }),
    runningProjects(db, companyId, { today, sort: "margin" }),
  ]);
  const shown = money.filter((m) => m.active || toPaisa(m.balance) !== 0n);
  const expenses = toPaisa(month.directCosts.amount) + toPaisa(month.operatingExpenses.amount);
  return {
    money: {
      accounts: shown,
      total: fromPaisa(shown.reduce((sum, m) => sum + toPaisa(m.balance), 0n)),
      negative: shown.filter((m) => m.kind === "CASH" && toPaisa(m.balance) < 0n).map((m) => m.name),
    },
    receivables,
    payables,
    month: { from: monthStart, to: today, income: month.income.amount, expenses: fromPaisa(expenses), net: month.netProfit.amount },
    /** Five running projects with the lowest margin, ones with no figures yet left out. */
    lowestMargin: projects.filter((p) => toPaisa(p.revenue) !== 0n || toPaisa(p.cost) !== 0n).slice(0, 5),
  };
}
