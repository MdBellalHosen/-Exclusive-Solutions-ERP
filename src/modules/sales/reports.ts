/** Receivables aging and customer statements (PRD AR-8). */
import { ageAmounts, type AgingTotals } from "../../lib/aging.ts";
import { fromDbDate, toDbDate } from "../../lib/dates.ts";
import { retentionReleaseDate } from "../../lib/milestones.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { SYSTEM_ACCOUNT_CODES } from "../ledger/system-accounts.ts";
import type { Db } from "../ledger/types.ts";
import { retentionCollectedByInvoice, settledByInvoice } from "./receivables.ts";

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

export type RetentionRow = {
  invoiceId: string;
  number: string;
  date: string;
  customerId: string;
  customer: string;
  projectId: string | null;
  project: string | null;
  held: string;
  collected: string;
  open: string;
  /** Commissioning date plus defect liability; null until the project has both. */
  dueDate: string | null;
  due: boolean;
};

/**
 * Retention still held on posted invoices on a date (PRD AR-6), with the date each falls due:
 * the project's commissioning date plus its defect liability period. Rows that are due come first.
 */
export async function retentionSchedule(db: Db, companyId: string, asOf: string) {
  const invoices = await db.invoice.findMany({
    where: { companyId, status: "POSTED", retentionAmount: { gt: 0 }, date: { lte: toDbDate(asOf) } },
    orderBy: [{ date: "asc" }, { number: "asc" }],
    select: {
      id: true,
      number: true,
      date: true,
      retentionAmount: true,
      customer: { select: { id: true, name: true } },
      project: { select: { id: true, code: true, commissioningDate: true, defectLiabilityMonths: true } },
    },
  });
  const collected = await retentionCollectedByInvoice(db, invoices.map((invoice) => invoice.id), asOf);

  const rows: RetentionRow[] = invoices.flatMap((invoice) => {
    const held = toPaisa(invoice.retentionAmount.toString());
    const got = collected.get(invoice.id) ?? 0n;
    if (held - got <= 0n) return [];
    const project = invoice.project;
    const dueDate = project
      ? retentionReleaseDate(project.commissioningDate ? fromDbDate(project.commissioningDate) : null, project.defectLiabilityMonths)
      : null;
    return [
      {
        invoiceId: invoice.id,
        number: invoice.number,
        date: fromDbDate(invoice.date),
        customerId: invoice.customer.id,
        customer: invoice.customer.name,
        projectId: project?.id ?? null,
        project: project?.code ?? null,
        held: fromPaisa(held),
        collected: fromPaisa(got),
        open: fromPaisa(held - got),
        dueDate,
        due: dueDate !== null && dueDate <= asOf,
      },
    ];
  });
  rows.sort((a, b) => {
    if (a.due !== b.due) return a.due ? -1 : 1;
    if (a.dueDate !== b.dueDate) return a.dueDate === null ? 1 : b.dueDate === null ? -1 : a.dueDate < b.dueDate ? -1 : 1;
    return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
  });

  const sum = (list: RetentionRow[]) => fromPaisa(list.reduce((acc, row) => acc + toPaisa(row.open), 0n));
  return { asOf, rows, open: sum(rows), dueNow: sum(rows.filter((row) => row.due)) };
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
