/**
 * Financial reports (PRD "Reports and dashboard"), read from posted ledger entries:
 * trial balance, profit and loss, balance sheet, cash flow, general ledger, day book and
 * expenses by category. Amounts are worked out in paisa and returned as decimal strings.
 */
import type { AccountType, Prisma, VoucherType } from "@prisma/client";
import { toDbDate } from "../../lib/dates.ts";
import { fiscalYearFor } from "../../lib/fiscal-year.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { addDays, change, previousPeriod } from "../../lib/report-periods.ts";
import { LedgerError } from "../ledger/errors.ts";
import { SYSTEM_ACCOUNT_CODES } from "../ledger/system-accounts.ts";
import type { Db } from "../ledger/types.ts";

export type Filters = { projectId?: string | null; partyId?: string | null };

const paisa = (value: { toString(): string } | null | undefined) => toPaisa(value?.toString() ?? "0");

type AccountInfo = {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  parentId: string | null;
  isGroup: boolean;
  isCash: boolean;
  isBank: boolean;
  isMobileWallet: boolean;
  isReceivable: boolean;
  isPayable: boolean;
  isTax: boolean;
  /** The top-level group the account sits under, e.g. 5000 Direct costs. */
  root: { code: string; name: string };
};

async function accountsWithRoots(db: Db, companyId: string): Promise<Map<string, AccountInfo>> {
  const accounts = await db.account.findMany({
    where: { companyId },
    select: {
      id: true,
      code: true,
      name: true,
      type: true,
      parentId: true,
      isGroup: true,
      isCash: true,
      isBank: true,
      isMobileWallet: true,
      isReceivable: true,
      isPayable: true,
      isTax: true,
    },
  });
  const byId = new Map(accounts.map((a) => [a.id, a]));
  const rootOf = (id: string) => {
    let account = byId.get(id)!;
    for (let i = 0; i < 20 && account.parentId && byId.has(account.parentId); i++) account = byId.get(account.parentId)!;
    return { code: account.code, name: account.name };
  };
  return new Map(accounts.map((a) => [a.id, { ...a, root: rootOf(a.id) }]));
}

function entryFilter(companyId: string, filters: Filters, date?: Prisma.DateTimeFilter): Prisma.LedgerEntryWhereInput {
  return {
    companyId,
    ...(date ? { date } : {}),
    ...(filters.projectId ? { projectId: filters.projectId } : {}),
    ...(filters.partyId ? { partyId: filters.partyId } : {}),
  };
}

/** Debit and credit per account for the entries matching the filter. */
async function sumsByAccount(db: Db, where: Prisma.LedgerEntryWhereInput): Promise<Map<string, { debit: bigint; credit: bigint }>> {
  const rows = await db.ledgerEntry.groupBy({ by: ["accountId"], where, _sum: { debit: true, credit: true } });
  return new Map(rows.map((r) => [r.accountId, { debit: paisa(r._sum.debit), credit: paisa(r._sum.credit) }]));
}

const range = (from: string, to: string) => ({ gte: toDbDate(from), lte: toDbDate(to) });

// ─── Trial balance ─────────────────────────────────────────────────────────

export type TrialBalanceRow = {
  accountId: string;
  code: string;
  name: string;
  type: AccountType;
  opening: string;
  debit: string;
  credit: string;
  closing: string;
};

/** Opening balance, movement and closing balance of every account with any, for [from, to]. */
export async function trialBalanceReport(db: Db, companyId: string, period: { from: string; to: string }, filters: Filters = {}) {
  const [accounts, before, during] = await Promise.all([
    accountsWithRoots(db, companyId),
    sumsByAccount(db, entryFilter(companyId, filters, { lt: toDbDate(period.from) })),
    sumsByAccount(db, entryFilter(companyId, filters, range(period.from, period.to))),
  ]);
  const ids = new Set([...before.keys(), ...during.keys()]);
  let closingDebit = 0n;
  let closingCredit = 0n;
  let movementDebit = 0n;
  let movementCredit = 0n;
  const rows: TrialBalanceRow[] = [];
  for (const id of ids) {
    const account = accounts.get(id);
    if (!account) continue;
    const b = before.get(id) ?? { debit: 0n, credit: 0n };
    const d = during.get(id) ?? { debit: 0n, credit: 0n };
    const opening = b.debit - b.credit;
    const closing = opening + d.debit - d.credit;
    if (opening === 0n && d.debit === 0n && d.credit === 0n) continue;
    movementDebit += d.debit;
    movementCredit += d.credit;
    if (closing > 0n) closingDebit += closing;
    else closingCredit -= closing;
    rows.push({
      accountId: id,
      code: account.code,
      name: account.name,
      type: account.type,
      opening: fromPaisa(opening),
      debit: fromPaisa(d.debit),
      credit: fromPaisa(d.credit),
      closing: fromPaisa(closing),
    });
  }
  rows.sort((a, b) => a.code.localeCompare(b.code));
  return {
    rows,
    totals: {
      debit: fromPaisa(movementDebit),
      credit: fromPaisa(movementCredit),
      closingDebit: fromPaisa(closingDebit),
      closingCredit: fromPaisa(closingCredit),
    },
    balanced: closingDebit === closingCredit,
  };
}

// ─── Profit and loss ───────────────────────────────────────────────────────

export type StatementLine = { accountId: string; code: string; name: string; amount: string; previous: string | null };
export type StatementGroup = { code: string; name: string; lines: StatementLine[]; total: string; previous: string | null };

/** Groups signed amounts per account under their top-level group, in code order. */
function grouped(
  accounts: Map<string, AccountInfo>,
  now: Map<string, bigint>,
  before: Map<string, bigint> | null,
  keep: (account: AccountInfo) => boolean,
): { groups: StatementGroup[]; total: bigint; previous: bigint } {
  const groups = new Map<string, { code: string; name: string; lines: StatementLine[]; total: bigint; previous: bigint }>();
  let total = 0n;
  let previous = 0n;
  const ids = new Set([...now.keys(), ...(before?.keys() ?? [])]);
  for (const id of ids) {
    const account = accounts.get(id);
    if (!account || !keep(account)) continue;
    const a = now.get(id) ?? 0n;
    const p = before?.get(id) ?? 0n;
    if (a === 0n && p === 0n) continue;
    const g = groups.get(account.root.code) ?? { ...account.root, lines: [], total: 0n, previous: 0n };
    g.lines.push({ accountId: id, code: account.code, name: account.name, amount: fromPaisa(a), previous: before ? fromPaisa(p) : null });
    g.total += a;
    g.previous += p;
    groups.set(account.root.code, g);
    total += a;
    previous += p;
  }
  return {
    groups: [...groups.values()]
      .sort((x, y) => x.code.localeCompare(y.code))
      .map((g) => ({
        code: g.code,
        name: g.name,
        lines: g.lines.sort((x, y) => x.code.localeCompare(y.code)),
        total: fromPaisa(g.total),
        previous: before ? fromPaisa(g.previous) : null,
      })),
    total,
    previous,
  };
}

/** Income (credit less debit) and expense (debit less credit) per account for a period. */
async function profitFigures(db: Db, companyId: string, accounts: Map<string, AccountInfo>, from: string, to: string, filters: Filters) {
  const sums = await sumsByAccount(db, entryFilter(companyId, filters, range(from, to)));
  const signed = new Map<string, bigint>();
  for (const [id, s] of sums) {
    const account = accounts.get(id);
    if (account?.type === "INCOME") signed.set(id, s.credit - s.debit);
    if (account?.type === "EXPENSE") signed.set(id, s.debit - s.credit);
  }
  return signed;
}

/** Direct costs are the expense groups whose code starts with 5 (the default chart's 5000 Direct costs). */
const isDirectCost = (account: AccountInfo) => account.type === "EXPENSE" && account.root.code.startsWith("5");

/** Profit and loss for a period, optionally against the period before it (PRD: "Did we make money?"). */
export async function profitAndLoss(
  db: Db,
  companyId: string,
  period: { from: string; to: string },
  options: Filters & { compare?: boolean } = {},
) {
  const accounts = await accountsWithRoots(db, companyId);
  const prior = options.compare ? previousPeriod(period.from, period.to) : null;
  const [now, before] = await Promise.all([
    profitFigures(db, companyId, accounts, period.from, period.to, options),
    prior ? profitFigures(db, companyId, accounts, prior.from, prior.to, options) : Promise.resolve(null),
  ]);
  const income = grouped(accounts, now, before, (a) => a.type === "INCOME");
  const direct = grouped(accounts, now, before, isDirectCost);
  const operating = grouped(accounts, now, before, (a) => a.type === "EXPENSE" && !isDirectCost(a));
  const pair = (a: bigint, p: bigint) => ({ amount: fromPaisa(a), previous: prior ? fromPaisa(p) : null, change: prior ? change(fromPaisa(a), fromPaisa(p)) : null });
  const gross = income.total - direct.total;
  const grossBefore = income.previous - direct.previous;
  const net = gross - operating.total;
  const netBefore = grossBefore - operating.previous;
  return {
    period,
    previousPeriod: prior,
    income: { groups: income.groups, ...pair(income.total, income.previous) },
    directCosts: { groups: direct.groups, ...pair(direct.total, direct.previous) },
    grossProfit: pair(gross, grossBefore),
    operatingExpenses: { groups: operating.groups, ...pair(operating.total, operating.previous) },
    netProfit: pair(net, netBefore),
  };
}

// ─── Balance sheet ─────────────────────────────────────────────────────────

async function balancesAt(db: Db, companyId: string, accounts: Map<string, AccountInfo>, asOf: string) {
  const sums = await sumsByAccount(db, entryFilter(companyId, {}, { lte: toDbDate(asOf) }));
  const fy = fiscalYearFor(asOf);
  const earlier = await sumsByAccount(db, entryFilter(companyId, {}, { lt: toDbDate(fy.startDate) }));
  const assets = new Map<string, bigint>();
  const claims = new Map<string, bigint>();
  let profitToDate = 0n;
  let profitEarlier = 0n;
  for (const [id, s] of sums) {
    const account = accounts.get(id);
    if (!account) continue;
    const net = s.debit - s.credit;
    if (account.type === "ASSET") assets.set(id, net);
    else if (account.type === "LIABILITY" || account.type === "EQUITY") claims.set(id, -net);
    else {
      profitToDate -= net;
      const e = earlier.get(id);
      if (e) profitEarlier -= e.debit - e.credit;
    }
  }
  return { assets, claims, profitThisYear: profitToDate - profitEarlier, profitEarlier, fiscalYear: fy };
}

/** What the company owns and owes on a date, optionally against another date. */
export async function balanceSheet(db: Db, companyId: string, asOf: string, compareAsOf?: string | null) {
  const accounts = await accountsWithRoots(db, companyId);
  const [now, before] = await Promise.all([
    balancesAt(db, companyId, accounts, asOf),
    compareAsOf ? balancesAt(db, companyId, accounts, compareAsOf) : Promise.resolve(null),
  ]);
  const assets = grouped(accounts, now.assets, before?.assets ?? null, (a) => a.type === "ASSET");
  const liabilities = grouped(accounts, now.claims, before?.claims ?? null, (a) => a.type === "LIABILITY");
  const equity = grouped(accounts, now.claims, before?.claims ?? null, (a) => a.type === "EQUITY");
  const v = (a: bigint, p: bigint | undefined) => ({ amount: fromPaisa(a), previous: before ? fromPaisa(p ?? 0n) : null });
  // Income and expenses are not closed to retained earnings yet, so the profit shows inside equity.
  const equityTotal = equity.total + now.profitThisYear + now.profitEarlier;
  const equityBefore = before ? equity.previous + before.profitThisYear + before.profitEarlier : 0n;
  return {
    asOf,
    compareAsOf: compareAsOf ?? null,
    assets: { groups: assets.groups, ...v(assets.total, assets.previous) },
    liabilities: { groups: liabilities.groups, ...v(liabilities.total, liabilities.previous) },
    equity: {
      groups: equity.groups,
      profitEarlierYears: v(now.profitEarlier, before?.profitEarlier),
      profitThisYear: v(now.profitThisYear, before?.profitThisYear),
      fiscalYear: now.fiscalYear.label,
      ...v(equityTotal, equityBefore),
    },
    liabilitiesAndEquity: v(liabilities.total + equityTotal, liabilities.previous + equityBefore),
    balanced: assets.total === liabilities.total + equityTotal,
  };
}

// ─── Cash flow ─────────────────────────────────────────────────────────────

export const CASH_FLOW_LINES = {
  CUSTOMERS: { section: "OPERATING", label: "Received from customers" },
  SUPPLIERS: { section: "OPERATING", label: "Paid to suppliers" },
  EXPENSES: { section: "OPERATING", label: "Expenses paid" },
  STAFF: { section: "OPERATING", label: "Staff advances and claims" },
  TAXES: { section: "OPERATING", label: "VAT and taxes" },
  OTHER_INCOME: { section: "OPERATING", label: "Other income received" },
  OTHER_OPERATING: { section: "OPERATING", label: "Other operating items" },
  FIXED_ASSETS: { section: "INVESTING", label: "Fixed assets bought and sold" },
  LOANS: { section: "FINANCING", label: "Loans taken and repaid" },
  EQUITY: { section: "FINANCING", label: "Owners' capital and drawings" },
} as const;
export type CashFlowLine = keyof typeof CASH_FLOW_LINES;

const isMoney = (a: AccountInfo) => !a.isGroup && (a.isCash || a.isBank || a.isMobileWallet);

function cashFlowLineOf(account: AccountInfo): CashFlowLine {
  const c = SYSTEM_ACCOUNT_CODES;
  if (account.isReceivable || account.code === c.customerAdvances) return "CUSTOMERS";
  if (account.isPayable || account.code === c.supplierAdvances || account.code === c.lcMargin) return "SUPPLIERS";
  if (account.code === c.staffAdvances) return "STAFF";
  if (account.isTax) return "TAXES";
  if (account.type === "EXPENSE") return "EXPENSES";
  if (account.type === "INCOME") return "OTHER_INCOME";
  if (account.type === "EQUITY") return "EQUITY";
  if (account.type === "ASSET" && account.root.code === "1500") return "FIXED_ASSETS";
  if (account.type === "LIABILITY" && account.root.code === "2500") return "LOANS";
  if (account.type === "LIABILITY" && account.root.code === "2000") return "EXPENSES";
  return "OTHER_OPERATING";
}

/**
 * Where cash came from and went (direct method). Every voucher that moves cash, bank or wallet
 * money is split by its other lines: what was credited brought money in, what was debited took it out.
 * Transfers between money accounts cancel out.
 */
export async function cashFlow(db: Db, companyId: string, period: { from: string; to: string }) {
  const accounts = await accountsWithRoots(db, companyId);
  const moneyIds = [...accounts.values()].filter(isMoney).map((a) => a.id);
  const [opening, closing, lines] = await Promise.all([
    db.ledgerEntry.aggregate({ where: { companyId, accountId: { in: moneyIds }, date: { lt: toDbDate(period.from) } }, _sum: { debit: true, credit: true } }),
    db.ledgerEntry.aggregate({ where: { companyId, accountId: { in: moneyIds }, date: { lte: toDbDate(period.to) } }, _sum: { debit: true, credit: true } }),
    db.ledgerEntry.groupBy({
      by: ["accountId"],
      where: {
        companyId,
        date: range(period.from, period.to),
        accountId: { notIn: moneyIds },
        voucher: { entries: { some: { accountId: { in: moneyIds } } } },
      },
      _sum: { debit: true, credit: true },
    }),
  ]);
  const totals = new Map<CashFlowLine, bigint>();
  const detail = new Map<CashFlowLine, { code: string; name: string; amount: bigint }[]>();
  for (const row of lines) {
    const account = accounts.get(row.accountId);
    if (!account) continue;
    const amount = paisa(row._sum.credit) - paisa(row._sum.debit);
    if (amount === 0n) continue;
    const line = cashFlowLineOf(account);
    totals.set(line, (totals.get(line) ?? 0n) + amount);
    detail.set(line, [...(detail.get(line) ?? []), { code: account.code, name: account.name, amount }]);
  }
  const sections = (["OPERATING", "INVESTING", "FINANCING"] as const).map((section) => {
    const keys = (Object.keys(CASH_FLOW_LINES) as CashFlowLine[]).filter((k) => CASH_FLOW_LINES[k].section === section && totals.has(k));
    const total = keys.reduce((s, k) => s + (totals.get(k) ?? 0n), 0n);
    return {
      section,
      lines: keys.map((k) => ({
        key: k,
        label: CASH_FLOW_LINES[k].label,
        amount: fromPaisa(totals.get(k) ?? 0n),
        accounts: (detail.get(k) ?? []).sort((a, b) => a.code.localeCompare(b.code)).map((d) => ({ ...d, amount: fromPaisa(d.amount) })),
      })),
      total: fromPaisa(total),
    };
  });
  const openingCash = paisa(opening._sum.debit) - paisa(opening._sum.credit);
  const closingCash = paisa(closing._sum.debit) - paisa(closing._sum.credit);
  const netChange = [...totals.values()].reduce((s, v) => s + v, 0n);
  return {
    period,
    sections,
    openingCash: fromPaisa(openingCash),
    netChange: fromPaisa(netChange),
    closingCash: fromPaisa(closingCash),
    /** True when opening + net change = closing, as it must be. */
    reconciles: openingCash + netChange === closingCash,
  };
}

// ─── General ledger ────────────────────────────────────────────────────────

/** Every entry on one account for a period, with a running balance (debit positive). */
export async function generalLedger(
  db: Db,
  companyId: string,
  accountId: string,
  period: { from: string; to: string },
  filters: Filters = {},
) {
  const account = await db.account.findFirst({ where: { id: accountId, companyId }, select: { id: true, code: true, name: true, type: true, isGroup: true } });
  if (!account) throw new LedgerError("NOT_FOUND", "Account not found.");
  if (account.isGroup) throw new LedgerError("INVALID_INPUT", "Choose an account that takes postings, not a group.");
  const base = { ...entryFilter(companyId, filters), accountId };
  const [before, entries] = await Promise.all([
    db.ledgerEntry.aggregate({ where: { ...base, date: { lt: toDbDate(period.from) } }, _sum: { debit: true, credit: true } }),
    db.ledgerEntry.findMany({
      where: { ...base, date: range(period.from, period.to) },
      orderBy: [{ date: "asc" }, { voucher: { number: "asc" } }, { id: "asc" }],
      take: 2000,
      select: {
        id: true,
        date: true,
        debit: true,
        credit: true,
        voucher: { select: { id: true, number: true, type: true, narration: true } },
        voucherLine: { select: { narration: true } },
        party: { select: { name: true } },
        project: { select: { code: true } },
      },
    }),
  ]);
  const opening = paisa(before._sum.debit) - paisa(before._sum.credit);
  let balance = opening;
  let debit = 0n;
  let credit = 0n;
  const lines = entries.map((e) => {
    const d = paisa(e.debit);
    const c = paisa(e.credit);
    balance += d - c;
    debit += d;
    credit += c;
    return {
      id: e.id,
      date: e.date,
      voucherId: e.voucher.id,
      number: e.voucher.number,
      type: e.voucher.type,
      narration: e.voucherLine?.narration || e.voucher.narration,
      party: e.party?.name ?? null,
      project: e.project?.code ?? null,
      debit: fromPaisa(d),
      credit: fromPaisa(c),
      balance: fromPaisa(balance),
    };
  });
  return {
    account,
    opening: fromPaisa(opening),
    lines,
    totals: { debit: fromPaisa(debit), credit: fromPaisa(credit) },
    closing: fromPaisa(balance),
    truncated: entries.length === 2000,
  };
}

// ─── Day book ──────────────────────────────────────────────────────────────

/** Every voucher posted with a date in the period, with its lines. */
export async function dayBook(db: Db, companyId: string, period: { from: string; to: string }, type?: VoucherType | null) {
  const vouchers = await db.voucher.findMany({
    where: { companyId, status: "POSTED", date: range(period.from, period.to), ...(type ? { type } : {}) },
    orderBy: [{ date: "asc" }, { number: "asc" }],
    take: 500,
    select: {
      id: true,
      number: true,
      date: true,
      type: true,
      narration: true,
      reference: true,
      entries: {
        orderBy: { id: "asc" },
        select: { debit: true, credit: true, account: { select: { code: true, name: true } }, party: { select: { name: true } } },
      },
    },
  });
  let total = 0n;
  const rows = vouchers.map((v) => {
    const amount = v.entries.reduce((s, e) => s + paisa(e.debit), 0n);
    total += amount;
    return {
      id: v.id,
      number: v.number,
      date: v.date,
      type: v.type,
      narration: v.narration,
      reference: v.reference,
      amount: fromPaisa(amount),
      lines: v.entries.map((e) => ({
        account: `${e.account.code} ${e.account.name}`,
        party: e.party?.name ?? null,
        debit: fromPaisa(paisa(e.debit)),
        credit: fromPaisa(paisa(e.credit)),
      })),
    };
  });
  return { rows, total: fromPaisa(total), truncated: vouchers.length === 500 };
}

// ─── Expenses by category ──────────────────────────────────────────────────

/** Where operating money goes: every expense account's total, its share, and the period before. */
export async function expensesByCategory(
  db: Db,
  companyId: string,
  period: { from: string; to: string },
  options: Filters & { compare?: boolean } = {},
) {
  const accounts = await accountsWithRoots(db, companyId);
  const prior = options.compare ? previousPeriod(period.from, period.to) : null;
  const [now, before] = await Promise.all([
    profitFigures(db, companyId, accounts, period.from, period.to, options),
    prior ? profitFigures(db, companyId, accounts, prior.from, prior.to, options) : Promise.resolve(null),
  ]);
  const result = grouped(accounts, now, before, (a) => a.type === "EXPENSE");
  const share = (amount: string) => {
    if (result.total <= 0n) return null;
    const tenths = (toPaisa(amount) * 1000n + result.total / 2n) / result.total;
    return `${tenths / 10n}.${(tenths < 0n ? -tenths : tenths) % 10n}`;
  };
  return {
    period,
    previousPeriod: prior,
    groups: result.groups.map((g) => ({
      ...g,
      share: share(g.total),
      lines: g.lines.map((l) => ({ ...l, share: share(l.amount), change: l.previous === null ? null : change(l.amount, l.previous) })),
    })),
    total: fromPaisa(result.total),
    previous: prior ? fromPaisa(result.previous) : null,
    change: prior ? change(fromPaisa(result.total), fromPaisa(result.previous)) : null,
  };
}

/** The first day of the fiscal year a date is in, for "year to date" defaults. */
export function yearStart(date: string): string {
  return fiscalYearFor(date).startDate;
}

/** The day before a date, for "balance on" comparisons. */
export function dayBefore(date: string): string {
  return addDays(date, -1);
}
