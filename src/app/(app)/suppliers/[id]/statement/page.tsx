import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CompanyLogo } from "@/components/company-logo";
import { PrintButton } from "@/components/ui/print-button";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { fiscalYearFor, toBusinessDate } from "@/lib/fiscal-year";
import { VOUCHER_TYPE_LABELS } from "@/lib/labels";
import { formatTaka } from "@/lib/money";
import { canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { getSupplier } from "@/modules/parties/suppliers";
import { supplierStatement } from "@/modules/purchases/reports";

export const metadata: Metadata = { title: "Supplier statement" };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const amount = (value: string) => (Number(value) === 0 ? "" : formatTaka(value, { symbol: false }));
const balance = (value: string) => {
  const n = Number(value);
  if (n === 0) return "0.00";
  return `${formatTaka(n < 0 ? value.slice(1) : value, { symbol: false })} ${n > 0 ? "Dr" : "Cr"}`;
};

export default async function StatementPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { id } = await params;
  const query = await searchParams;
  const supplier = await getSupplier(prisma, DEFAULT_COMPANY_ID, id);
  if (!supplier) notFound();

  const today = toBusinessDate();
  const to = query.to && ISO.test(query.to) ? query.to : today;
  const from = query.from && ISO.test(query.from) ? query.from : fiscalYearFor(to).startDate;
  const statement = await supplierStatement(prisma, DEFAULT_COMPANY_ID, supplier.id, from, to);
  const company = await prisma.company.findUniqueOrThrow({ where: { id: DEFAULT_COMPANY_ID } });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 print:hidden">
        <Link href={`/suppliers/${supplier.id}`} className="text-sm text-slate-600 underline">
          ← {supplier.name}
        </Link>
        <div className="flex items-end gap-3">
          <form method="get" className="flex items-end gap-2">
            <label className="text-sm font-medium text-slate-700">
              From
              <input type="date" name="from" defaultValue={from} className="mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            </label>
            <label className="text-sm font-medium text-slate-700">
              To
              <input type="date" name="to" defaultValue={to} className="mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            </label>
            <button type="submit" className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
              Show
            </button>
          </form>
          <PrintButton />
        </div>
      </div>

      <article className="space-y-5 rounded-lg border border-slate-200 bg-white p-6 print:border-0 print:p-0">
        <header className="flex flex-wrap justify-between gap-4 text-sm">
          <div className="flex items-start gap-3">
            <CompanyLogo size={56} />
            <div>
              <p className="font-semibold">{company.name}</p>
              <p className="whitespace-pre-line text-slate-600">{company.address}</p>
            </div>
          </div>
          <div className="text-right">
            <h1 className="text-lg font-semibold">Statement of account</h1>
            <p className="tabular-nums text-slate-600">
              {formatDate(from)} to {formatDate(to)}
            </p>
          </div>
        </header>
        <div className="text-sm">
          <p className="font-medium">{supplier.name}</p>
          <p className="whitespace-pre-line text-slate-600">{supplier.address}</p>
        </div>

        <table className="w-full text-sm">
          <thead className="border-y border-slate-300 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-2 py-2">Date</th>
              <th className="px-2 py-2">Document</th>
              <th className="px-2 py-2">Details</th>
              <th className="px-2 py-2 text-right">Debit ৳</th>
              <th className="px-2 py-2 text-right">Credit ৳</th>
              <th className="px-2 py-2 text-right">Balance ৳</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <tr className="text-slate-600">
              <td className="px-2 py-2 tabular-nums">{formatDate(from)}</td>
              <td className="px-2 py-2" colSpan={4}>
                Opening balance
              </td>
              <td className="px-2 py-2 text-right tabular-nums">{balance(statement.opening)}</td>
            </tr>
            {statement.lines.map((line, i) => (
              <tr key={`${line.voucherId}-${i}`}>
                <td className="px-2 py-2 tabular-nums">{formatDate(line.date)}</td>
                <td className="px-2 py-2">
                  <Link href={`/vouchers/${line.voucherId}`} className="text-brand-700 hover:underline print:text-inherit">
                    {line.number}
                  </Link>{" "}
                  <span className="text-xs text-slate-500">{VOUCHER_TYPE_LABELS[line.type]}</span>
                </td>
                <td className="px-2 py-2 text-slate-600">{line.narration}</td>
                <td className="px-2 py-2 text-right tabular-nums">{amount(line.debit)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{amount(line.credit)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{balance(line.balance)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-slate-300 font-semibold">
            <tr>
              <td className="px-2 py-2" colSpan={3}>
                Closing balance on {formatDate(to)}
              </td>
              <td className="px-2 py-2 text-right tabular-nums">{amount(statement.totalDebit)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{amount(statement.totalCredit)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{balance(statement.closing)}</td>
            </tr>
          </tfoot>
        </table>
        <p className="text-xs text-slate-500">
          Cr: we owe the supplier this amount. Dr: the supplier holds this much of ours as an advance or LC margin. Foreign bills are in Taka at their bill rate.
        </p>
      </article>
    </div>
  );
}
