/** Statements of account for customers and suppliers. */
import { fromDbDate, toDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import type { Db } from "./types.ts";

export type StatementLine = {
  date: string;
  voucherId: string;
  number: string;
  type: string;
  narration: string;
  debit: string;
  credit: string;
  balance: string;
};

/**
 * A party's statement for a period over some accounts: opening balance, every posting with
 * that party, and the running balance (debit less credit).
 */
export async function partyStatement(
  db: Db,
  companyId: string,
  partyId: string,
  codes: readonly string[],
  from: string,
  to: string,
) {
  const accounts = await db.account.findMany({ where: { companyId, code: { in: [...codes] } }, select: { id: true } });
  const accountIds = accounts.map((account) => account.id);

  const before = await db.ledgerEntry.aggregate({
    where: { companyId, partyId, accountId: { in: accountIds }, date: { lt: toDbDate(from) } },
    _sum: { debit: true, credit: true },
  });
  const opening = toPaisa(before._sum.debit?.toString() ?? "0") - toPaisa(before._sum.credit?.toString() ?? "0");

  const entries = await db.ledgerEntry.findMany({
    where: {
      companyId,
      partyId,
      accountId: { in: accountIds },
      date: { gte: toDbDate(from), lte: toDbDate(to) },
    },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }, { voucherId: "asc" }, { voucherLine: { lineNo: "asc" } }],
    include: {
      voucher: { select: { id: true, number: true, type: true, narration: true } },
      voucherLine: { select: { narration: true } },
    },
  });

  let running = opening;
  let totalDebit = 0n;
  let totalCredit = 0n;
  const lines: StatementLine[] = entries.map((entry) => {
    const debit = toPaisa(entry.debit.toString());
    const credit = toPaisa(entry.credit.toString());
    running += debit - credit;
    totalDebit += debit;
    totalCredit += credit;
    return {
      date: fromDbDate(entry.date),
      voucherId: entry.voucher.id,
      number: entry.voucher.number ?? "",
      type: entry.voucher.type,
      narration: [entry.voucher.narration, entry.voucherLine?.narration].filter(Boolean).join(" — "),
      debit: fromPaisa(debit),
      credit: fromPaisa(credit),
      balance: fromPaisa(running),
    };
  });

  return {
    from,
    to,
    opening: fromPaisa(opening),
    lines,
    totalDebit: fromPaisa(totalDebit),
    totalCredit: fromPaisa(totalCredit),
    closing: fromPaisa(running),
  };
}
