import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { formatTaka } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { listBills } from "@/modules/purchases/bills";

export const metadata: Metadata = { title: "Bills" };

const FILTERS = [
  { key: "all", label: "All" },
  { key: "DRAFT", label: "Drafts" },
  { key: "POSTED", label: "Posted" },
  { key: "CANCELLED", label: "Cancelled" },
] as const;

const STATUS_STYLE: Record<string, string> = {
  DRAFT: "bg-amber-100 text-amber-900",
  POSTED: "bg-green-100 text-green-800",
  CANCELLED: "bg-slate-100 text-slate-500",
};

export default async function BillsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { status } = await searchParams;
  const active = FILTERS.find((filter) => filter.key === status)?.key ?? "all";
  const bills = await listBills(prisma, DEFAULT_COMPANY_ID, { status: active === "all" ? undefined : active });

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Bills</h1>
          <p className="mt-1 text-sm text-slate-600">
            Supplier bills for equipment, materials, contractors and expenses, with input VAT from their Mushak 6.3.
          </p>
        </div>
        {can(user.roles, "documents.draft") && (
          <Link href="/bills/new" className="rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">
            New bill
          </Link>
        )}
      </header>

      <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
        {FILTERS.map((filter) => (
          <Link
            key={filter.key}
            href={filter.key === "all" ? "/bills" : `/bills?status=${filter.key}`}
            className={`rounded-full px-3 py-1 text-sm ${active === filter.key ? "bg-slate-900 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"}`}
          >
            {filter.label}
          </Link>
        ))}
      </nav>

      {bills.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-600">
          No bills here yet.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="text-left text-xs">
              <tr>
                <th className="px-4 py-2">Bill</th>
                <th className="px-4 py-2">Date</th>
                <th className="px-4 py-2">Supplier</th>
                <th className="px-4 py-2">Their invoice</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2 text-right">Total ৳</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bills.map((bill) => (
                <tr key={bill.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2 font-medium">
                    <Link href={`/bills/${bill.id}`} className="text-brand-700 hover:underline">
                      {bill.status === "POSTED" ? bill.number : "Draft"}
                    </Link>
                  </td>
                  <td className="px-4 py-2 tabular-nums">{formatDate(fromDbDate(bill.date))}</td>
                  <td className="px-4 py-2">{bill.supplier.name}</td>
                  <td className="px-4 py-2">{bill.supplierInvoiceNo ?? ""}</td>
                  <td className="px-4 py-2">
                    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ring-current/20 ${STATUS_STYLE[bill.status]}`}>
                      {bill.status === "POSTED" ? "Posted" : bill.status === "DRAFT" ? "Draft" : "Cancelled"}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {formatTaka(bill.total.toString(), { symbol: false })}
                    {bill.currency !== "BDT" && bill.foreignTotal && (
                      <span className="block text-xs text-slate-500">
                        {bill.currency} {formatTaka(bill.foreignTotal.toString(), { symbol: false })}
                      </span>
                    )}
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
