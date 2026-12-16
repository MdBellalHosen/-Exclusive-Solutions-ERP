import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { StatusBadge } from "@/components/ui/status-badge";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { VOUCHER_TYPE_LABELS } from "@/lib/labels";
import { formatTaka } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { countVouchersByStatus, listVouchers } from "@/modules/ledger/queries";

export const metadata: Metadata = { title: "Vouchers" };

const FILTERS = [
  { key: "all", label: "All" },
  { key: "DRAFT", label: "Drafts" },
  { key: "SUBMITTED", label: "Waiting to post" },
  { key: "POSTED", label: "Posted" },
  { key: "CANCELLED", label: "Cancelled" },
] as const;

export default async function VouchersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");

  const { status } = await searchParams;
  const active = FILTERS.find((filter) => filter.key === status)?.key ?? "all";
  const [vouchers, counts] = await Promise.all([
    listVouchers(prisma, DEFAULT_COMPANY_ID, { status: active === "all" ? undefined : active }),
    countVouchersByStatus(prisma, DEFAULT_COMPANY_ID),
  ]);
  const total = Object.values(counts).reduce((sum, n) => sum + (n ?? 0), 0);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Vouchers</h1>
          <p className="mt-1 text-sm text-slate-600">
            Payments, receipts, journals and contras. Posted vouchers are final; mistakes are reversed.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link href="/vouchers/recurring" className="text-sm text-brand-700 hover:underline">
            Recurring vouchers
          </Link>
          {can(user.roles, "documents.draft") && (
            <Link
              href="/vouchers/new"
              className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
            >
              New voucher
            </Link>
          )}
        </div>
      </header>

      <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
        {FILTERS.map((filter) => {
          const count = filter.key === "all" ? total : (counts[filter.key] ?? 0);
          const isActive = filter.key === active;
          return (
            <Link
              key={filter.key}
              href={filter.key === "all" ? "/vouchers" : `/vouchers?status=${filter.key}`}
              aria-current={isActive ? "page" : undefined}
              className={
                isActive
                  ? "rounded-full bg-slate-900 px-3 py-1 text-sm text-white"
                  : "rounded-full bg-white px-3 py-1 text-sm text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
              }
            >
              {filter.label} <span className="tabular-nums opacity-70">{count}</span>
            </Link>
          );
        })}
      </nav>

      {vouchers.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-600">
          No vouchers here yet.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2">Number</th>
                <th className="px-4 py-2">Date</th>
                <th className="px-4 py-2">Type</th>
                <th className="px-4 py-2">Narration</th>
                <th className="px-4 py-2 text-right">Amount</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2">Entered by</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {vouchers.map((voucher) => (
                <tr key={voucher.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2 font-medium">
                    <Link href={`/vouchers/${voucher.id}`} className="text-brand-700 underline-offset-2 hover:underline">
                      {voucher.number ?? "Not numbered"}
                    </Link>
                  </td>
                  <td className="px-4 py-2 tabular-nums">{formatDate(fromDbDate(voucher.date))}</td>
                  <td className="px-4 py-2">{VOUCHER_TYPE_LABELS[voucher.type]}</td>
                  <td className="max-w-xs truncate px-4 py-2 text-slate-600">{voucher.narration ?? ""}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatTaka(voucher.totalAmount.toString())}</td>
                  <td className="px-4 py-2">
                    <StatusBadge status={voucher.status} />
                  </td>
                  <td className="px-4 py-2 text-slate-600">{voucher.createdBy.name}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
