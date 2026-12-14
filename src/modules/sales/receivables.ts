/** What customers owe: open invoices and balances, read from invoices, allocations and the ledger. */
import { toDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { SYSTEM_ACCOUNT_CODES } from "../ledger/system-accounts.ts";
import type { Db, Tx } from "../ledger/types.ts";

export type OpenInvoice = {
  id: string;
  number: string;
  date: Date;
  dueDate: Date | null;
  projectId: string | null;
  /** Total minus retention: what was billed to receivables. */
  receivable: string;
  settled: string;
  outstanding: string;
};

/** Settled amount per invoice, from all allocations (reversals add negative rows). */
export async function settledByInvoice(db: Db | Tx, invoiceIds: string[], asOf?: string): Promise<Map<string, bigint>> {
  if (invoiceIds.length === 0) return new Map();
  const sums = await db.allocation.groupBy({
    by: ["invoiceId"],
    where: { invoiceId: { in: invoiceIds }, ...(asOf ? { voucher: { date: { lte: toDbDate(asOf) } } } : {}) },
    _sum: { amount: true },
  });
  return new Map(
    sums.flatMap((row) => (row.invoiceId ? [[row.invoiceId, toPaisa(row._sum.amount?.toString() ?? "0")] as const] : [])),
  );
}

/** Posted invoices of a customer that still have something to collect, oldest first. */
export async function openInvoices(db: Db | Tx, companyId: string, customerId: string): Promise<OpenInvoice[]> {
  const invoices = await db.invoice.findMany({
    where: { companyId, customerId, status: "POSTED" },
    orderBy: [{ date: "asc" }, { number: "asc" }],
    select: { id: true, number: true, date: true, dueDate: true, projectId: true, total: true, retentionAmount: true },
  });
  const settled = await settledByInvoice(db, invoices.map((invoice) => invoice.id));

  return invoices.flatMap((invoice) => {
    const receivable = toPaisa(invoice.total.toString()) - toPaisa(invoice.retentionAmount.toString());
    const paid = settled.get(invoice.id) ?? 0n;
    const outstanding = receivable - paid;
    if (outstanding <= 0n) return [];
    return [
      {
        id: invoice.id,
        number: invoice.number,
        date: invoice.date,
        dueDate: invoice.dueDate,
        projectId: invoice.projectId,
        receivable: fromPaisa(receivable),
        settled: fromPaisa(paid),
        outstanding: fromPaisa(outstanding),
      },
    ];
  });
}

/** A customer's ledger balances: owed to us, retention held, and advances we hold for them. */
export async function customerBalances(db: Db | Tx, companyId: string, customerId: string) {
  const codes = [SYSTEM_ACCOUNT_CODES.receivable, SYSTEM_ACCOUNT_CODES.retention, SYSTEM_ACCOUNT_CODES.customerAdvances];
  const accounts = await db.account.findMany({ where: { companyId, code: { in: codes } }, select: { id: true, code: true } });
  const sums = await db.ledgerEntry.groupBy({
    by: ["accountId"],
    where: { companyId, partyId: customerId, accountId: { in: accounts.map((a) => a.id) } },
    _sum: { debit: true, credit: true },
  });
  const net = (code: string) => {
    const account = accounts.find((a) => a.code === code);
    const row = sums.find((s) => s.accountId === account?.id);
    return toPaisa(row?._sum.debit?.toString() ?? "0") - toPaisa(row?._sum.credit?.toString() ?? "0");
  };
  return {
    receivable: fromPaisa(net(SYSTEM_ACCOUNT_CODES.receivable)),
    retention: fromPaisa(net(SYSTEM_ACCOUNT_CODES.retention)),
    /** Advances are a liability, so a credit balance is shown as a positive amount. */
    advances: fromPaisa(-net(SYSTEM_ACCOUNT_CODES.customerAdvances)),
  };
}
