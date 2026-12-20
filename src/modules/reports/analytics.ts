/**
 * Figures over time for the dashboard and the Accounts page: revenue, costs, profit and the
 * cash balance per day or per month, and the latest entries. Read from posted ledger entries,
 * with the same definitions as the profit and loss statement (statements.ts).
 */
import { fromDbDate, toDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { addDays } from "../../lib/report-periods.ts";
import type { Db } from "../ledger/types.ts";

const paisa = (value: { toString(): string } | null | undefined) => toPaisa(value?.toString() ?? "0");

export type TrendPoint = { key: string; revenue: string; costs: string; profit: string; balance: string };
export type Bucket = "day" | "week" | "month";

/** The first date of each bucket from `from` to `to`. Weeks count back from `to`, so the last one is whole. */
export function bucketStarts(from: string, to: string, bucket: Bucket): string[] {
  const out: string[] = [];
  if (bucket === "month") {
    let index = Number(from.slice(0, 4)) * 12 + Number(from.slice(5, 7)) - 1;
    const last = Number(to.slice(0, 4)) * 12 + Number(to.slice(5, 7)) - 1;
    for (; index <= last; index++) out.push(`${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}-01`);
    if (out[0] < from) out[0] = from;
    return out;
  }
  const step = bucket === "week" ? 7 : 1;
  for (let start = addDays(to, 1 - step); ; start = addDays(start, -step)) {
    if (start <= from) {
      out.unshift(from);
      return out;
    }
    out.unshift(start);
  }
}

/** Revenue, all costs, profit, and the closing cash, bank and wallet balance for each bucket. */
export async function trend(db: Db, companyId: string, from: string, to: string, bucket: Bucket): Promise<TrendPoint[]> {
  const money = { OR: [{ isCash: true }, { isBank: true }, { isMobileWallet: true }] };
  const [accounts, rows, opening] = await Promise.all([
    db.account.findMany({ where: { companyId, OR: [{ type: { in: ["INCOME", "EXPENSE"] } }, ...money.OR] }, select: { id: true, type: true } }),
    db.ledgerEntry.groupBy({
      by: ["date", "accountId"],
      where: { companyId, date: { gte: toDbDate(from), lte: toDbDate(to) }, account: { OR: [{ type: { in: ["INCOME", "EXPENSE"] } }, ...money.OR] } },
      _sum: { debit: true, credit: true },
    }),
    db.ledgerEntry.aggregate({ where: { companyId, date: { lt: toDbDate(from) }, account: money }, _sum: { debit: true, credit: true } }),
  ]);
  const typeOf = new Map(accounts.map((a) => [a.id, a.type]));
  const starts = bucketStarts(from, to, bucket);
  const sums = starts.map(() => ({ revenue: 0n, costs: 0n, cash: 0n }));
  for (const row of rows) {
    const date = fromDbDate(row.date);
    const sum = sums[starts.findLastIndex((start) => start <= date)];
    const net = paisa(row._sum.debit) - paisa(row._sum.credit);
    const type = typeOf.get(row.accountId);
    if (type === "INCOME") sum.revenue -= net;
    else if (type === "EXPENSE") sum.costs += net;
    else sum.cash += net;
  }
  let balance = paisa(opening._sum.debit) - paisa(opening._sum.credit);
  return starts.map((key, i) => {
    const s = sums[i];
    balance += s.cash;
    return { key, revenue: fromPaisa(s.revenue), costs: fromPaisa(s.costs), profit: fromPaisa(s.revenue - s.costs), balance: fromPaisa(balance) };
  });
}

/** Revenue and costs of the given projects together, month by month. */
export async function projectTrend(db: Db, companyId: string, projectIds: string[], from: string, to: string) {
  const starts = bucketStarts(from, to, "month");
  const sums = starts.map(() => ({ revenue: 0n, costs: 0n }));
  const [accounts, rows] = await Promise.all([
    db.account.findMany({ where: { companyId, type: { in: ["INCOME", "EXPENSE"] } }, select: { id: true, type: true } }),
    db.ledgerEntry.groupBy({
      by: ["date", "accountId"],
      where: { companyId, projectId: { in: projectIds }, date: { gte: toDbDate(from), lte: toDbDate(to) }, account: { type: { in: ["INCOME", "EXPENSE"] } } },
      _sum: { debit: true, credit: true },
    }),
  ]);
  const typeOf = new Map(accounts.map((a) => [a.id, a.type]));
  for (const row of rows) {
    const date = fromDbDate(row.date);
    const sum = sums[starts.findLastIndex((start) => start <= date)];
    const net = paisa(row._sum.debit) - paisa(row._sum.credit);
    if (typeOf.get(row.accountId) === "INCOME") sum.revenue -= net;
    else sum.costs += net;
  }
  return starts.map((key, i) => ({ key, revenue: fromPaisa(sums[i].revenue), costs: fromPaisa(sums[i].costs) }));
}

/** The latest posted vouchers, by when they were posted: what just happened in the books. */
export async function recentActivity(db: Db, companyId: string, take = 8, period?: { from: string; to: string }) {
  const vouchers = await db.voucher.findMany({
    where: { companyId, status: "POSTED", ...(period ? { date: { gte: toDbDate(period.from), lte: toDbDate(period.to) } } : {}) },
    orderBy: period ? [{ date: "desc" }, { postedAt: "desc" }] : [{ postedAt: "desc" }],
    take,
    select: {
      id: true,
      number: true,
      type: true,
      date: true,
      postedAt: true,
      narration: true,
      totalAmount: true,
      createdBy: { select: { name: true } },
      entries: { where: { partyId: { not: null } }, take: 1, select: { party: { select: { name: true } } } },
    },
  });
  return vouchers.map((v) => ({
    id: v.id,
    number: v.number,
    type: v.type,
    date: fromDbDate(v.date),
    postedAt: v.postedAt?.toISOString() ?? null,
    text: v.entries[0]?.party?.name ?? v.narration ?? "",
    amount: v.totalAmount.toString(),
    by: v.createdBy.name,
  }));
}
