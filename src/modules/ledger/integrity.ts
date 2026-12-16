/**
 * The books health check (PRD non-functional "Correctness": a nightly job checks total debit
 * equals total credit and emails Admin if not). It also checks each posted voucher on its own,
 * and that the monthly balance summary used by reports agrees with the ledger.
 */
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import type { Db } from "./types.ts";

const paisa = (value: { toString(): string } | null | undefined) => toPaisa(value?.toString() ?? "0");

export type BooksProblem = { kind: "TOTALS" | "VOUCHER" | "MONTHLY"; message: string };

export async function checkBooks(db: Db, companyId: string) {
  const [totals, byVoucher, vouchers, periods, accounts] = await Promise.all([
    db.ledgerEntry.aggregate({ where: { companyId }, _sum: { debit: true, credit: true }, _count: true }),
    db.ledgerEntry.groupBy({ by: ["voucherId"], where: { companyId }, _sum: { debit: true, credit: true } }),
    db.voucher.findMany({ where: { companyId, status: "POSTED" }, select: { id: true, number: true, totalAmount: true } }),
    db.fiscalPeriod.findMany({ where: { companyId }, select: { id: true, label: true, startDate: true, endDate: true } }),
    db.account.findMany({ where: { companyId }, select: { id: true, code: true } }),
  ]);
  const problems: BooksProblem[] = [];
  const debit = paisa(totals._sum.debit);
  const credit = paisa(totals._sum.credit);
  if (debit !== credit) {
    problems.push({ kind: "TOTALS", message: `Total debits ${fromPaisa(debit)} do not equal total credits ${fromPaisa(credit)}.` });
  }

  const sums = new Map(byVoucher.map((v) => [v.voucherId, { debit: paisa(v._sum.debit), credit: paisa(v._sum.credit) }]));
  for (const voucher of vouchers) {
    const s = sums.get(voucher.id);
    const label = voucher.number ?? voucher.id;
    if (!s) problems.push({ kind: "VOUCHER", message: `${label} is posted but has no ledger entries.` });
    else if (s.debit !== s.credit) problems.push({ kind: "VOUCHER", message: `${label} does not balance: debits ${fromPaisa(s.debit)}, credits ${fromPaisa(s.credit)}.` });
    else if (s.debit !== paisa(voucher.totalAmount)) problems.push({ kind: "VOUCHER", message: `${label} shows ${fromPaisa(paisa(voucher.totalAmount))} but its entries total ${fromPaisa(s.debit)}.` });
  }
  const posted = new Set(vouchers.map((v) => v.id));
  for (const voucherId of sums.keys()) {
    if (!posted.has(voucherId)) problems.push({ kind: "VOUCHER", message: `Ledger entries belong to a voucher that is not posted (${voucherId}).` });
  }

  // The monthly summary must equal the ledger, account by account, month by month.
  const code = new Map(accounts.map((a) => [a.id, a.code]));
  const monthly = await db.monthlyBalance.findMany({ where: { companyId }, select: { accountId: true, fiscalPeriodId: true, debit: true, credit: true } });
  for (const period of periods) {
    const ledger = await db.ledgerEntry.groupBy({
      by: ["accountId"],
      where: { companyId, date: { gte: period.startDate, lte: period.endDate } },
      _sum: { debit: true, credit: true },
    });
    const summary = new Map(monthly.filter((m) => m.fiscalPeriodId === period.id).map((m) => [m.accountId, m]));
    const seen = new Set<string>();
    for (const row of ledger) {
      seen.add(row.accountId);
      const m = summary.get(row.accountId);
      if (!m || paisa(m.debit) !== paisa(row._sum.debit) || paisa(m.credit) !== paisa(row._sum.credit)) {
        problems.push({ kind: "MONTHLY", message: `The ${period.label} summary for account ${code.get(row.accountId) ?? row.accountId} does not match its entries.` });
      }
    }
    for (const [accountId, m] of summary) {
      if (!seen.has(accountId) && (paisa(m.debit) !== 0n || paisa(m.credit) !== 0n)) {
        problems.push({ kind: "MONTHLY", message: `The ${period.label} summary for account ${code.get(accountId) ?? accountId} has amounts with no entries behind them.` });
      }
    }
  }

  return {
    checkedAt: new Date(),
    entries: totals._count,
    vouchers: vouchers.length,
    debit: fromPaisa(debit),
    credit: fromPaisa(credit),
    problems,
    healthy: problems.length === 0,
  };
}
