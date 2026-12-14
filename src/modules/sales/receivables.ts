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
  /** Retention held back on the invoice, and what of it is still to collect. */
  retentionHeld: string;
  retentionOpen: string;
};

async function allocatedByInvoice(db: Db | Tx, invoiceIds: string[], asOf?: string) {
  if (invoiceIds.length === 0) return [];
  return db.allocation.groupBy({
    by: ["invoiceId"],
    where: { invoiceId: { in: invoiceIds }, ...(asOf ? { voucher: { date: { lte: toDbDate(asOf) } } } : {}) },
    _sum: { amount: true, retentionAmount: true },
  });
}

/** Settled amount per invoice, from all allocations (reversals add negative rows). Retention is not included. */
export async function settledByInvoice(db: Db | Tx, invoiceIds: string[], asOf?: string): Promise<Map<string, bigint>> {
  const sums = await allocatedByInvoice(db, invoiceIds, asOf);
  return new Map(
    sums.flatMap((row) => (row.invoiceId ? [[row.invoiceId, toPaisa(row._sum.amount?.toString() ?? "0")] as const] : [])),
  );
}

/** Retention collected per invoice. */
export async function retentionCollectedByInvoice(
  db: Db | Tx,
  invoiceIds: string[],
  asOf?: string,
): Promise<Map<string, bigint>> {
  const sums = await allocatedByInvoice(db, invoiceIds, asOf);
  return new Map(
    sums.flatMap((row) =>
      row.invoiceId ? [[row.invoiceId, toPaisa(row._sum.retentionAmount?.toString() ?? "0")] as const] : [],
    ),
  );
}

/** Posted invoices of a customer that still have something to collect, receivable or retention, oldest first. */
export async function openInvoices(db: Db | Tx, companyId: string, customerId: string): Promise<OpenInvoice[]> {
  const invoices = await db.invoice.findMany({
    where: { companyId, customerId, status: "POSTED" },
    orderBy: [{ date: "asc" }, { number: "asc" }],
    select: { id: true, number: true, date: true, dueDate: true, projectId: true, total: true, retentionAmount: true },
  });
  const ids = invoices.map((invoice) => invoice.id);
  const [settled, retentionCollected] = await Promise.all([
    settledByInvoice(db, ids),
    retentionCollectedByInvoice(db, ids),
  ]);

  return invoices.flatMap((invoice) => {
    const retentionHeld = toPaisa(invoice.retentionAmount.toString());
    const receivable = toPaisa(invoice.total.toString()) - retentionHeld;
    const paid = settled.get(invoice.id) ?? 0n;
    const outstanding = receivable - paid;
    const retentionOpen = retentionHeld - (retentionCollected.get(invoice.id) ?? 0n);
    if (outstanding <= 0n && retentionOpen <= 0n) return [];
    return [
      {
        id: invoice.id,
        number: invoice.number,
        date: invoice.date,
        dueDate: invoice.dueDate,
        projectId: invoice.projectId,
        receivable: fromPaisa(receivable),
        settled: fromPaisa(paid),
        outstanding: fromPaisa(outstanding > 0n ? outstanding : 0n),
        retentionHeld: fromPaisa(retentionHeld),
        retentionOpen: fromPaisa(retentionOpen > 0n ? retentionOpen : 0n),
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
