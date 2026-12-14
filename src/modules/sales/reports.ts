/** Receivables aging and customer statements (PRD AR-8). */
import { ageAmounts, type AgingTotals } from "../../lib/aging.ts";
import { fromDbDate, toDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { SYSTEM_ACCOUNT_CODES } from "../ledger/system-accounts.ts";
import type { Db } from "../ledger/types.ts";
import { settledByInvoice } from "./receivables.ts";

export type AgingRow = AgingTotals & { customerId: string; name: string; invoices: number; oldest: string };

/**
 * Open invoices of every customer on a date, by age: invoices dated up to that day,
 * less what receipts dated up to that day settled. Retention is not included: it is not due yet.
 */
export async function receivablesAging(db: Db, companyId: string, asOf: string) {
  const invoices = await db.invoice.findMany({
    where: { companyId, status: "POSTED", date: { lte: toDbDate(asOf) } },
    select: { id: true, date: true, total: true, retentionAmount: true, customer: { select: { id: true, name: true } } },
  });
  const settled = await settledByInvoice(db, invoices.map((invoice) => invoice.id), asOf);

  const byCustomer = new Map<string, { name: string; items: { date: string; amount: string }[] }>();
  for (const invoice of invoices) {
    const open =
      toPaisa(invoice.total.toString()) - toPaisa(invoice.retentionAmount.toString()) - (settled.get(invoice.id) ?? 0n);
    if (open <= 0n) continue;
    const entry = byCustomer.get(invoice.customer.id) ?? { name: invoice.customer.name, items: [] };
    entry.items.push({ date: fromDbDate(invoice.date), amount: fromPaisa(open) });
    byCustomer.set(invoice.customer.id, entry);
  }

  const rows: AgingRow[] = [...byCustomer.entries()].map(([customerId, { name, items }]) => ({
    customerId,
    name,
    invoices: items.length,
    oldest: items.map((item) => item.date).sort()[0],
    ...ageAmounts(items, asOf),
  }));
  rows.sort((a, b) => {
    const diff = toPaisa(b.total) - toPaisa(a.total);
    return diff === 0n ? a.name.localeCompare(b.name) : diff > 0n ? 1 : -1;
  });

  const sum = (key: keyof AgingTotals) => fromPaisa(rows.reduce((acc, row) => acc + toPaisa(row[key]), 0n));
  return {
    asOf,
    rows,
    totals: {
      d0_30: sum("d0_30"),
      d31_60: sum("d31_60"),
      d61_90: sum("d61_90"),
      d90_plus: sum("d90_plus"),
      total: sum("total"),
    } satisfies AgingTotals,
  };
}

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
 * A customer's statement for a period: opening balance, every posting to their
 * receivable, retention and advance accounts, and the running balance.
 * A positive balance is what the customer owes after advances.
 */
export async function customerStatement(db: Db, companyId: string, customerId: string, from: string, to: string) {
  const codes = [SYSTEM_ACCOUNT_CODES.receivable, SYSTEM_ACCOUNT_CODES.retention, SYSTEM_ACCOUNT_CODES.customerAdvances];
  const accounts = await db.account.findMany({ where: { companyId, code: { in: codes } }, select: { id: true } });
  const accountIds = accounts.map((account) => account.id);

  const before = await db.ledgerEntry.aggregate({
    where: { companyId, partyId: customerId, accountId: { in: accountIds }, date: { lt: toDbDate(from) } },
    _sum: { debit: true, credit: true },
  });
  const opening = toPaisa(before._sum.debit?.toString() ?? "0") - toPaisa(before._sum.credit?.toString() ?? "0");

  const entries = await db.ledgerEntry.findMany({
    where: {
      companyId,
      partyId: customerId,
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
