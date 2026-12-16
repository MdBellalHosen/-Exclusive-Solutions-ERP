import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { formatTaka } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { listInvoices } from "@/modules/sales/invoices";

export const metadata: Metadata = { title: "Invoices" };

const FILTERS = [
  { key: "all", label: "All" },
  { key: "DRAFT", label: "Drafts" },
  { key: "POSTED", label: "Posted" },
  { key: "CANCELLED", label: "Cancelled" },
] as const;

const STATUS_STYLE: Record<string, string> = {
  DRAFT: "bg-slate-100 text-slate-700",
  POSTED: "bg-green-100 text-green-800",
  CANCELLED: "bg-red-50 text-red-700",
};

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { status } = await searchParams;
  const active = FILTERS.find((filter) => filter.key === status)?.key ?? "all";
  const invoices = await listInvoices(prisma, DEFAULT_COMPANY_ID, {
    status: active === "all" ? undefined : active,
  });

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Invoices</h1>
          <p className="mt-1 text-sm text-slate-600">
            Mushak 6.3 tax invoices. A draft gets its serial number when it is posted.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/invoices/recurring" className="text-sm text-brand-700 underline">
            Recurring invoices
          </Link>
          {can(user.roles, "documents.draft") && (
            <Link href="/invoices/new" className="rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">
              New invoice
            </Link>
          )}
        </div>
      </header>

      <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
        {FILTERS.map((filter) => (
          <Link
            key={filter.key}
            href={filter.key === "all" ? "/invoices" : `/invoices?status=${filter.key}`}
            aria-current={filter.key === active ? "page" : undefined}
            className={
              filter.key === active
                ? "rounded-full bg-slate-900 px-3 py-1 text-sm text-white"
                : "rounded-full bg-white px-3 py-1 text-sm text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
            }
          >
            {filter.label}
          </Link>
        ))}
      </nav>

      {invoices.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-600">
          No invoices here yet.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="text-left text-xs">
              <tr>
                <th className="px-4 py-2">Number</th>
                <th className="px-4 py-2">Date</th>
                <th className="px-4 py-2">Customer</th>
                <th className="px-4 py-2 text-right">Total</th>
                <th className="px-4 py-2">Due</th>
                <th className="px-4 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoices.map((invoice) => (
                <tr key={invoice.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2 font-medium">
                    <Link href={`/invoices/${invoice.id}`} className="text-brand-700 hover:underline">
                      {invoice.status === "POSTED" ? invoice.number : "Draft"}
                    </Link>
                  </td>
                  <td className="px-4 py-2 tabular-nums">{formatDate(fromDbDate(invoice.date))}</td>
                  <td className="px-4 py-2">{invoice.customer.name}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatTaka(invoice.total.toString())}</td>
                  <td className="px-4 py-2 tabular-nums">{invoice.dueDate ? formatDate(fromDbDate(invoice.dueDate)) : ""}</td>
                  <td className="px-4 py-2">
                    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ring-current/20 ${STATUS_STYLE[invoice.status]}`}>
                      {invoice.status === "POSTED" ? "Posted" : invoice.status === "DRAFT" ? "Draft" : "Cancelled"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
