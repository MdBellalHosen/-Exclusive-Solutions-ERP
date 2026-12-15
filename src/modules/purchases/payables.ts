/** What we owe suppliers: open bills and balances, read from bills, posted allocations and the ledger. */
import { toDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { SYSTEM_ACCOUNT_CODES } from "../ledger/system-accounts.ts";
import type { Db, Tx } from "../ledger/types.ts";

const paisa = (value: { toString(): string } | null | undefined) => toPaisa(value?.toString() ?? "0");

/** BDT and foreign amounts settled on each bill by posted vouchers (dated up to asOf, when given). */
export async function settledByBill(db: Db | Tx, billIds: string[], asOf?: string) {
  if (billIds.length === 0) return new Map<string, { bdt: bigint; foreign: bigint }>();
  const rows = await db.allocation.groupBy({
    by: ["billId"],
    where: {
      billId: { in: billIds },
      voucher: { status: "POSTED", ...(asOf ? { date: { lte: toDbDate(asOf) } } : {}) },
    },
    _sum: { amount: true, foreignAmount: true },
  });
  return new Map(
    rows.flatMap((row) =>
      row.billId ? [[row.billId, { bdt: paisa(row._sum.amount), foreign: paisa(row._sum.foreignAmount) }] as const] : [],
    ),
  );
}

export type OpenBill = {
  id: string;
  number: string;
  supplierInvoiceNo: string | null;
  date: Date;
  dueDate: Date | null;
  projectId: string | null;
  currency: string;
  fxRate: string;
  /** BDT. */
  total: string;
  bdtLeft: string;
  /** In the bill's currency; null for a BDT bill. */
  foreignTotal: string | null;
  foreignLeft: string | null;
};

/** Posted bills of a supplier with something left to pay, oldest first. */
export async function openBills(db: Db | Tx, companyId: string, supplierId: string): Promise<OpenBill[]> {
  const bills = await db.bill.findMany({
    where: { companyId, supplierId, status: "POSTED" },
    orderBy: [{ date: "asc" }, { number: "asc" }],
  });
  const settled = await settledByBill(db, bills.map((bill) => bill.id));
  return bills.flatMap((bill) => {
    const done = settled.get(bill.id) ?? { bdt: 0n, foreign: 0n };
    const bdtLeft = paisa(bill.total) - done.bdt;
    const foreign = bill.currency !== "BDT";
    const foreignLeft = foreign ? paisa(bill.foreignTotal) - done.foreign : null;
    if ((foreign ? (foreignLeft as bigint) : bdtLeft) <= 0n) return [];
    return [
      {
        id: bill.id,
        number: bill.number,
        supplierInvoiceNo: bill.supplierInvoiceNo,
        date: bill.date,
        dueDate: bill.dueDate,
        projectId: bill.projectId,
        currency: bill.currency,
        fxRate: bill.fxRate.toString(),
        total: fromPaisa(paisa(bill.total)),
        bdtLeft: fromPaisa(bdtLeft),
        foreignTotal: foreign ? fromPaisa(paisa(bill.foreignTotal)) : null,
        foreignLeft: foreignLeft === null ? null : fromPaisa(foreignLeft),
      },
    ];
  });
}

/** A supplier's ledger balances: what we owe them, and advances and LC margin paid to them. */
export async function supplierBalances(db: Db | Tx, companyId: string, supplierId: string) {
  const codes = [SYSTEM_ACCOUNT_CODES.payable, SYSTEM_ACCOUNT_CODES.supplierAdvances, SYSTEM_ACCOUNT_CODES.lcMargin];
  const accounts = await db.account.findMany({ where: { companyId, code: { in: codes } }, select: { id: true, code: true } });
  const sums = await db.ledgerEntry.groupBy({
    by: ["accountId"],
    where: { companyId, partyId: supplierId, accountId: { in: accounts.map((a) => a.id) } },
    _sum: { debit: true, credit: true },
  });
  const net = (code: string) => {
    const account = accounts.find((a) => a.code === code);
    const row = sums.find((s) => s.accountId === account?.id);
    return paisa(row?._sum.debit) - paisa(row?._sum.credit);
  };
  return {
    /** Payables are a liability, so a credit balance is shown as a positive amount. */
    payable: fromPaisa(-net(SYSTEM_ACCOUNT_CODES.payable)),
    advances: fromPaisa(net(SYSTEM_ACCOUNT_CODES.supplierAdvances)),
    lcMargin: fromPaisa(net(SYSTEM_ACCOUNT_CODES.lcMargin)),
  };
}
