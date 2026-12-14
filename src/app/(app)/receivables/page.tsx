import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PrintButton } from "@/components/ui/print-button";
import { AGING_BUCKETS } from "@/lib/aging";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { formatTaka } from "@/lib/money";
import { canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { receivablesAging, retentionSchedule } from "@/modules/sales/reports";

export const metadata: Metadata = { title: "Receivables aging and retention" };

const cell = (value: string) => (Number(value) === 0 ? "—" : formatTaka(value, { symbol: false }));

export default async function ReceivablesAgingPage({ searchParams }: { searchParams: Promise<{ asOf?: string }> }) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { asOf: asOfParam } = await searchParams;
  const asOf = asOfParam && /^\d{4}-\d{2}-\d{2}$/.test(asOfParam) ? asOfParam : toBusinessDate();
  const [report, retention] = await Promise.all([
    receivablesAging(prisma, DEFAULT_COMPANY_ID, asOf),
    retentionSchedule(prisma, DEFAULT_COMPANY_ID, asOf),
  ]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="hidden text-sm text-slate-500 print:block">Exclusive Solutions Ltd.</p>
          <h1 className="text-2xl font-semibold">Receivables aging and retention</h1>
          <p className="mt-1 text-sm text-slate-600">
            What each customer owes on open invoices, by days since the invoice date, as at {formatDate(asOf)}.
            Retention is not included until it falls due.
          </p>
        </div>
        <div className="flex items-end gap-3 print:hidden">
          <form method="get" className="flex items-end gap-2">
            <label className="text-sm font-medium text-slate-700">
              As at
              <input type="date" name="asOf" defaultValue={asOf} className="mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            </label>
            <button type="submit" className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
              Show
            </button>
          </form>
          <PrintButton />
        </div>
      </header>

      {report.rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-600">
          No customer owes anything on open invoices.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2">Customer</th>
                <th className="px-4 py-2 text-right">Invoices</th>
                <th className="px-4 py-2">Oldest</th>
                {AGING_BUCKETS.map((bucket) => (
                  <th key={bucket.key} className="px-4 py-2 text-right">
                    {bucket.label}
                  </th>
                ))}
                <th className="px-4 py-2 text-right">Total ৳</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.rows.map((row) => (
                <tr key={row.customerId}>
                  <td className="px-4 py-2 font-medium">
                    <Link href={`/customers/${row.customerId}`} className="text-brand-700 hover:underline">
                      {row.name}
                    </Link>
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{row.invoices}</td>
                  <td className="px-4 py-2 tabular-nums">{formatDate(row.oldest)}</td>
                  {AGING_BUCKETS.map((bucket) => (
                    <td key={bucket.key} className={`px-4 py-2 text-right tabular-nums ${bucket.key === "d90_plus" && Number(row[bucket.key]) > 0 ? "font-medium text-red-700" : ""}`}>
                      {cell(row[bucket.key])}
                    </td>
                  ))}
                  <td className="px-4 py-2 text-right font-medium tabular-nums">{cell(row.total)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold">
              <tr>
                <td className="px-4 py-2" colSpan={3}>
                  Total
                </td>
                {AGING_BUCKETS.map((bucket) => (
                  <td key={bucket.key} className="px-4 py-2 text-right tabular-nums">
                    {cell(report.totals[bucket.key])}
                  </td>
                ))}
                <td className="px-4 py-2 text-right tabular-nums">{cell(report.totals.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <section className="space-y-3 print:break-before-page">
        <div>
          <h2 className="text-lg font-semibold">Retention held</h2>
          <p className="mt-1 text-sm text-slate-600">
            Retention falls due when the project&apos;s defect liability period ends (commissioning date plus the period).
            Collect it with a receipt.
            {Number(retention.dueNow) > 0 && (
              <span className="font-medium text-red-700"> {formatTaka(retention.dueNow)} is due now.</span>
            )}
          </p>
        </div>
        {retention.rows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-6 text-center text-sm text-slate-600">
            No retention is held.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2">Falls due</th>
                  <th className="px-4 py-2">Customer</th>
                  <th className="px-4 py-2">Project</th>
                  <th className="px-4 py-2">Invoice</th>
                  <th className="px-4 py-2 text-right">Held ৳</th>
                  <th className="px-4 py-2 text-right">Collected or credited ৳</th>
                  <th className="px-4 py-2 text-right">To collect ৳</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {retention.rows.map((row) => (
                  <tr key={row.invoiceId}>
                    <td className={`px-4 py-2 tabular-nums ${row.due ? "font-medium text-red-700" : ""}`}>
                      {row.dueDate ? formatDate(row.dueDate) : <span className="text-slate-500">Not set</span>}
                      {row.due && " · due"}
                    </td>
                    <td className="px-4 py-2">
                      <Link href={`/customers/${row.customerId}`} className="text-brand-700 hover:underline">
                        {row.customer}
                      </Link>
                    </td>
                    <td className="px-4 py-2">
                      {row.projectId ? (
                        <Link href={`/projects/${row.projectId}`} className="hover:underline">
                          {row.project}
                        </Link>
                      ) : (
                        ""
                      )}
                    </td>
                    <td className="px-4 py-2">
                      <Link href={`/invoices/${row.invoiceId}`} className="hover:underline">
                        {row.number}
                      </Link>{" "}
                      <span className="text-xs text-slate-500">{formatDate(row.date)}</span>
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">{cell(row.held)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{cell(row.collected)}</td>
                    <td className="px-4 py-2 text-right font-medium tabular-nums">{cell(row.open)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold">
                <tr>
                  <td className="px-4 py-2" colSpan={6}>
                    Total to collect
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{cell(retention.open)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
