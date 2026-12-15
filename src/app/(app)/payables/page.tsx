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
import { payablesAging, supplierAdvancesHeld } from "@/modules/purchases/reports";

export const metadata: Metadata = { title: "Payables aging" };

const cell = (value: string) => (Number(value) === 0 ? "—" : formatTaka(value, { symbol: false }));

export default async function PayablesAgingPage({ searchParams }: { searchParams: Promise<{ asOf?: string }> }) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { asOf: asOfParam } = await searchParams;
  const asOf = asOfParam && /^\d{4}-\d{2}-\d{2}$/.test(asOfParam) ? asOfParam : toBusinessDate();
  const [report, advances] = await Promise.all([
    payablesAging(prisma, DEFAULT_COMPANY_ID, asOf),
    supplierAdvancesHeld(prisma, DEFAULT_COMPANY_ID, asOf),
  ]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="hidden text-sm text-slate-500 print:block">Exclusive Solutions Ltd.</p>
          <h1 className="text-2xl font-semibold">Payables aging</h1>
          <p className="mt-1 text-sm text-slate-600">
            What we owe each supplier on posted bills, by days since the bill date, as at {formatDate(asOf)}. Foreign
            bills are in Taka at their bill rate.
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
          We owe no supplier anything on posted bills.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2">Supplier</th>
                <th className="px-4 py-2 text-right">Bills</th>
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
                <tr key={row.supplierId}>
                  <td className="px-4 py-2 font-medium">
                    <Link href={`/suppliers/${row.supplierId}`} className="text-brand-700 hover:underline">
                      {row.name}
                    </Link>
                    {row.foreign && <span className="ml-1 text-xs font-normal text-slate-500">(foreign)</span>}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{row.bills}</td>
                  <td className="px-4 py-2 tabular-nums">{formatDate(row.oldest)}</td>
                  {AGING_BUCKETS.map((bucket) => (
                    <td
                      key={bucket.key}
                      className={`px-4 py-2 text-right tabular-nums ${bucket.key === "d90_plus" && Number(row[bucket.key]) > 0 ? "font-medium text-red-700" : ""}`}
                    >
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

      <section className="space-y-3">
        <div>
          <h2 className="text-lg font-semibold">Advances and LC margin held by suppliers</h2>
          <p className="mt-1 text-sm text-slate-600">
            Paid ahead of bills and not yet set off. Set them off by paying a bill &ldquo;from&rdquo; the advance account.
          </p>
        </div>
        {advances.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-6 text-center text-sm text-slate-600">
            No supplier holds an advance or LC margin.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2">Supplier</th>
                  <th className="px-4 py-2 text-right">Advances ৳</th>
                  <th className="px-4 py-2 text-right">LC margin ৳</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {advances.map((row) => (
                  <tr key={row.supplierId}>
                    <td className="px-4 py-2">
                      <Link href={`/suppliers/${row.supplierId}`} className="text-brand-700 hover:underline">
                        {row.name}
                      </Link>
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">{cell(row.advances)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{cell(row.lcMargin)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
