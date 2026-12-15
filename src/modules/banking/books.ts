/**
 * Cash, bank and mobile wallet accounts and their books (PRD BNK-1, BNK-4).
 * Each money account is its own ledger account; its book is its ledger, day by day.
 */
import { fromDbDate, toDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can } from "../../lib/permissions.ts";
import { createAccount } from "../ledger/accounts.ts";
import { LedgerError } from "../ledger/errors.ts";
import type { Actor, Db, Tx } from "../ledger/types.ts";

export const MONEY_KINDS = ["CASH", "BANK", "WALLET"] as const;
export type MoneyKind = (typeof MONEY_KINDS)[number];

const MONEY_GROUP_CODE = "1100";
const paisa = (value: { toString(): string } | null | undefined) => toPaisa(value?.toString() ?? "0");

export function moneyKind(account: { isCash: boolean; isBank: boolean; isMobileWallet: boolean }): MoneyKind | null {
  if (account.isCash) return "CASH";
  if (account.isBank) return "BANK";
  if (account.isMobileWallet) return "WALLET";
  return null;
}

/** Money accounts with their balance on a date (debit less credit). */
export async function listMoneyAccounts(db: Db, companyId: string, asOf: string) {
  const accounts = await db.account.findMany({
    where: { companyId, isGroup: false, OR: [{ isCash: true }, { isBank: true }, { isMobileWallet: true }] },
    orderBy: { code: "asc" },
  });
  const sums = await db.ledgerEntry.groupBy({
    by: ["accountId"],
    where: { companyId, accountId: { in: accounts.map((a) => a.id) }, date: { lte: toDbDate(asOf) } },
    _sum: { debit: true, credit: true },
    _max: { date: true },
  });
  return accounts.map((account) => {
    const row = sums.find((s) => s.accountId === account.id);
    return {
      id: account.id,
      code: account.code,
      name: account.name,
      kind: moneyKind(account) as MoneyKind,
      active: account.active,
      balance: fromPaisa(paisa(row?._sum.debit) - paisa(row?._sum.credit)),
      lastEntry: row?._max.date ? fromDbDate(row._max.date) : null,
    };
  });
}

/** The next free code under 1100 Cash and bank, e.g. 1160. */
export async function nextMoneyAccountCode(db: Db | Tx, companyId: string): Promise<string> {
  const codes = await db.account.findMany({
    where: { companyId, code: { startsWith: "11" } },
    select: { code: true },
  });
  const used = new Set(codes.map((c) => c.code));
  for (let n = 1110; n <= 1199; n += 10) if (!used.has(String(n))) return String(n);
  for (let n = 1101; n <= 1199; n += 1) if (!used.has(String(n))) return String(n);
  throw new LedgerError("INVALID_INPUT", "There is no free code left under 1100. Add the account from the chart of accounts.");
}

/** Adds a cash box, bank account or mobile wallet under 1100 Cash and bank. Admin only. */
export async function addMoneyAccount(
  db: Db,
  input: { companyId: string; kind: string; name: string },
  actor: Actor,
): Promise<{ id: string; code: string }> {
  if (!can(actor.roles, "settings.manage")) throw new LedgerError("NOT_ALLOWED", "Only an Admin can add accounts.");
  if (!(MONEY_KINDS as readonly string[]).includes(input.kind)) throw new LedgerError("INVALID_INPUT", "Choose cash, bank or wallet.");
  const group = await db.account.findFirst({ where: { companyId: input.companyId, code: MONEY_GROUP_CODE, isGroup: true } });
  if (!group) throw new LedgerError("NOT_FOUND", "The 1100 Cash and bank group is missing.");
  const code = await nextMoneyAccountCode(db, input.companyId);
  const { id } = await createAccount(
    db,
    {
      companyId: input.companyId,
      parentId: group.id,
      code,
      name: input.name,
      isGroup: false,
      flags: { isCash: input.kind === "CASH", isBank: input.kind === "BANK", isMobileWallet: input.kind === "WALLET" },
    },
    actor,
  );
  return { id, code };
}

export type BookLine = {
  voucherId: string;
  number: string;
  type: string;
  party: string | null;
  narration: string;
  received: string;
  paid: string;
  balance: string;
};

/**
 * The cash or bank book of one account for a period: opening balance, then each day's entries
 * with the running balance and the day's closing balance.
 */
export async function moneyBook(db: Db, companyId: string, accountId: string, from: string, to: string) {
  const account = await db.account.findFirst({ where: { id: accountId, companyId } });
  if (!account || !moneyKind(account)) return null;

  const before = await db.ledgerEntry.aggregate({
    where: { companyId, accountId, date: { lt: toDbDate(from) } },
    _sum: { debit: true, credit: true },
  });
  const opening = paisa(before._sum.debit) - paisa(before._sum.credit);
  const entries = await db.ledgerEntry.findMany({
    where: { companyId, accountId, date: { gte: toDbDate(from), lte: toDbDate(to) } },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }, { voucherId: "asc" }, { voucherLine: { lineNo: "asc" } }],
    include: {
      voucher: { select: { id: true, number: true, type: true, narration: true } },
      voucherLine: { select: { narration: true } },
      party: { select: { name: true } },
    },
  });

  let running = opening;
  let received = 0n;
  let paid = 0n;
  let lowest: { date: string; balance: bigint } | null = null;
  const days: { date: string; lines: BookLine[]; closing: string }[] = [];
  for (const entry of entries) {
    const date = fromDbDate(entry.date);
    const debit = paisa(entry.debit);
    const credit = paisa(entry.credit);
    running += debit - credit;
    received += debit;
    paid += credit;
    let day = days.at(-1);
    if (!day || day.date !== date) {
      day = { date, lines: [], closing: "0.00" };
      days.push(day);
    }
    day.lines.push({
      voucherId: entry.voucher.id,
      number: entry.voucher.number ?? "",
      type: entry.voucher.type,
      party: entry.party?.name ?? null,
      narration: [entry.voucher.narration, entry.voucherLine?.narration].filter(Boolean).join(" — "),
      received: fromPaisa(debit),
      paid: fromPaisa(credit),
      balance: fromPaisa(running),
    });
    day.closing = fromPaisa(running);
    if (!lowest || running < lowest.balance) lowest = { date, balance: running };
  }

  return {
    account: { id: account.id, code: account.code, name: account.name, kind: moneyKind(account) as MoneyKind },
    from,
    to,
    opening: fromPaisa(opening),
    days,
    received: fromPaisa(received),
    paid: fromPaisa(paid),
    closing: fromPaisa(running),
    /** The lowest balance in the period, when a cash account went below zero. */
    wentNegative: account.isCash && lowest && lowest.balance < 0n ? { date: lowest.date, balance: fromPaisa(lowest.balance) } : null,
  };
}

/**
 * Cash accounts a voucher takes below zero (PRD BNK-4): for each cash account the voucher
 * pays out of, the balance at the end of its date once it is counted. A posted voucher is already
 * in the ledger; a draft is added on top.
 */
export async function cashWarnings(db: Db, voucherId: string) {
  const voucher = await db.voucher.findUnique({
    where: { id: voucherId },
    include: { lines: { include: { account: true } } },
  });
  if (!voucher || voucher.status === "CANCELLED") return [];
  const cashLines = voucher.lines.filter((line) => line.account.isCash && paisa(line.credit) > 0n);
  const warnings: { accountId: string; account: string; balance: string }[] = [];
  for (const accountId of new Set(cashLines.map((line) => line.accountId))) {
    const sums = await db.ledgerEntry.aggregate({
      where: { companyId: voucher.companyId, accountId, date: { lte: voucher.date } },
      _sum: { debit: true, credit: true },
    });
    let balance = paisa(sums._sum.debit) - paisa(sums._sum.credit);
    if (voucher.status !== "POSTED") {
      for (const line of voucher.lines.filter((l) => l.accountId === accountId)) balance += paisa(line.debit) - paisa(line.credit);
    }
    if (balance < 0n) {
      const account = cashLines.find((line) => line.accountId === accountId)!.account;
      warnings.push({ accountId, account: `${account.code} ${account.name}`, balance: fromPaisa(balance) });
    }
  }
  return warnings;
}
