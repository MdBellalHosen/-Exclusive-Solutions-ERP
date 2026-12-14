import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { formatTaka } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { listReceipts } from "@/modules/sales/receipts";

export const metadata: Metadata = { title: "Receipts" };

export default async function ReceiptsPage() {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const receipts = await listReceipts(prisma, DEFAULT_COMPANY_ID);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Receipts</h1>
          <p className="mt-1 text-sm text-slate-600">Money received from customers, and the invoices each receipt settled.</p>
        </div>
        {can(user.roles, "documents.post") && (
          <Link href="/receipts/new" className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">
            Record receipt
          </Link>
        )}
      </header>

      {receipts.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-600">
          No receipts yet.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2">Number</th>
                <th className="px-4 py-2">Date</th>
                <th className="px-4 py-2">Customer</th>
                <th className="px-4 py-2">Settled</th>
                <th className="px-4 py-2 text-right">Total incl. tax withheld</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {receipts.map((receipt) => (
                <tr key={receipt.id} className={receipt.reversedBy ? "text-slate-400" : "hover:bg-slate-50"}>
                  <td className="px-4 py-2 font-medium">
                    <Link href={`/vouchers/${receipt.id}`} className="text-brand-700 hover:underline">
                      {receipt.number}
                    </Link>
                    {receipt.reversedBy && <span className="ml-2 text-xs">(reversed by {receipt.reversedBy})</span>}
                  </td>
                  <td className="px-4 py-2 tabular-nums">{formatDate(receipt.date)}</td>
                  <td className="px-4 py-2">{receipt.customer}</td>
                  <td className="px-4 py-2 text-slate-600">{receipt.invoices || "Advance"}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatTaka(receipt.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
