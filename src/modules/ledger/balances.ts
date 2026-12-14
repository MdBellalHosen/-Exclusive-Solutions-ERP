import type { AccountType } from "@prisma/client";
import { toDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import type { Db, Tx } from "./types.ts";

export type AccountBalance = {
  accountId: string;
  code: string;
  name: string;
  type: AccountType;
  /** Sum of debits posted to the account. */
  debit: string;
  /** Sum of credits posted to the account. */
  credit: string;
  /** Debit minus credit: positive is a debit balance, negative a credit balance. */
  balance: string;
};

export type TrialBalance = { rows: AccountBalance[]; totalDebit: string; totalCredit: string };

/** Posted totals per account, read from ledger_entries, up to and including `asOf` if given. */
export async function trialBalance(
  db: Db | Tx,
  companyId: string,
  options: { asOf?: string } = {},
): Promise<TrialBalance> {
  const grouped = await db.ledgerEntry.groupBy({
    by: ["accountId"],
    where: { companyId, ...(options.asOf ? { date: { lte: toDbDate(options.asOf) } } : {}) },
    _sum: { debit: true, credit: true },
  });

  const accounts = await db.account.findMany({
    where: { companyId, id: { in: grouped.map((row) => row.accountId) } },
    select: { id: true, code: true, name: true, type: true },
  });
  const byId = new Map(accounts.map((account) => [account.id, account]));

  let totalDebit = 0n;
  let totalCredit = 0n;
  const rows: AccountBalance[] = [];
  for (const row of grouped) {
    const account = byId.get(row.accountId);
    if (!account) continue;
    const debit = toPaisa(row._sum.debit?.toString() ?? "0");
    const credit = toPaisa(row._sum.credit?.toString() ?? "0");
    totalDebit += debit;
    totalCredit += credit;
    rows.push({
      accountId: account.id,
      code: account.code,
      name: account.name,
      type: account.type,
      debit: fromPaisa(debit),
      credit: fromPaisa(credit),
      balance: fromPaisa(debit - credit),
    });
  }
  rows.sort((a, b) => a.code.localeCompare(b.code));

  return { rows, totalDebit: fromPaisa(totalDebit), totalCredit: fromPaisa(totalCredit) };
}
