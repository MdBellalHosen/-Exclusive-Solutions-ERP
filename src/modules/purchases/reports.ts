/** Payables aging and supplier statements (PRD AP-7). */
import { ageAmounts, type AgingTotals } from "../../lib/aging.ts";
import { fromDbDate, toDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { partyStatement } from "../ledger/party-statement.ts";
import { SYSTEM_ACCOUNT_CODES } from "../ledger/system-accounts.ts";
import type { Db } from "../ledger/types.ts";
import { settledByBill } from "./payables.ts";

export type PayablesAgingRow = AgingTotals & { supplierId: string; name: string; bills: number; oldest: string; foreign: boolean };

/**
 * What we owe each supplier on a date, by age of the bill: bills dated up to that day, less what
 * posted payments and debit notes dated up to that day settled. Foreign bills count at their bill
 * rate in Taka.
 */
export async function payablesAging(db: Db, companyId: string, asOf: string) {
  const bills = await db.bill.findMany({
    where: { companyId, status: "POSTED", date: { lte: toDbDate(asOf) } },
    select: { id: true, date: true, total: true, currency: true, supplier: { select: { id: true, name: true } } },
  });
  const settled = await settledByBill(db, bills.map((bill) => bill.id), asOf);

  const bySupplier = new Map<string, { name: string; foreign: boolean; items: { date: string; amount: string }[] }>();
  for (const bill of bills) {
    const left = toPaisa(bill.total.toString()) - (settled.get(bill.id)?.bdt ?? 0n);
    if (left <= 0n) continue;
    const entry = bySupplier.get(bill.supplier.id) ?? { name: bill.supplier.name, foreign: false, items: [] };
    entry.foreign ||= bill.currency !== "BDT";
    entry.items.push({ date: fromDbDate(bill.date), amount: fromPaisa(left) });
    bySupplier.set(bill.supplier.id, entry);
  }

  const rows: PayablesAgingRow[] = [...bySupplier.entries()].map(([supplierId, { name, foreign, items }]) => ({
    supplierId,
    name,
    foreign,
    bills: items.length,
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
    totals: { d0_30: sum("d0_30"), d31_60: sum("d31_60"), d61_90: sum("d61_90"), d90_plus: sum("d90_plus"), total: sum("total") } satisfies AgingTotals,
  };
}

/** Advances and LC margin paid to suppliers and not yet set off, on a date. */
export async function supplierAdvancesHeld(db: Db, companyId: string, asOf: string) {
  const accounts = await db.account.findMany({
    where: { companyId, code: { in: [SYSTEM_ACCOUNT_CODES.supplierAdvances, SYSTEM_ACCOUNT_CODES.lcMargin] } },
    select: { id: true, code: true },
  });
  const sums = await db.ledgerEntry.groupBy({
    by: ["partyId", "accountId"],
    where: { companyId, accountId: { in: accounts.map((a) => a.id) }, partyId: { not: null }, date: { lte: toDbDate(asOf) } },
    _sum: { debit: true, credit: true },
  });
  const parties = await db.party.findMany({
    where: { id: { in: [...new Set(sums.flatMap((row) => (row.partyId ? [row.partyId] : [])))] }, isSupplier: true },
    select: { id: true, name: true },
  });
  const rows = parties
    .map((party) => {
      const net = (code: string) => {
        const accountId = accounts.find((a) => a.code === code)?.id;
        const row = sums.find((s) => s.partyId === party.id && s.accountId === accountId);
        return toPaisa(row?._sum.debit?.toString() ?? "0") - toPaisa(row?._sum.credit?.toString() ?? "0");
      };
      return {
        supplierId: party.id,
        name: party.name,
        advances: net(SYSTEM_ACCOUNT_CODES.supplierAdvances),
        lcMargin: net(SYSTEM_ACCOUNT_CODES.lcMargin),
      };
    })
    .filter((row) => row.advances !== 0n || row.lcMargin !== 0n)
    .sort((a, b) => a.name.localeCompare(b.name));
  return rows.map((row) => ({ ...row, advances: fromPaisa(row.advances), lcMargin: fromPaisa(row.lcMargin) }));
}

/**
 * A supplier's statement for a period over payables, advances and LC margin. The running balance
 * is debit less credit: negative is what we owe them, positive is what they hold of ours.
 */
export function supplierStatement(db: Db, companyId: string, supplierId: string, from: string, to: string) {
  const codes = [SYSTEM_ACCOUNT_CODES.payable, SYSTEM_ACCOUNT_CODES.supplierAdvances, SYSTEM_ACCOUNT_CODES.lcMargin];
  return partyStatement(db, companyId, supplierId, codes, from, to);
}
