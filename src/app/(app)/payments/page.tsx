import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { formatTaka } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { listSupplierPayments } from "@/modules/purchases/payments";

export const metadata: Metadata = { title: "Supplier payments" };

export default async function PaymentsPage() {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const payments = await listSupplierPayments(prisma, DEFAULT_COMPANY_ID);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Supplier payments</h1>
          <p className="mt-1 text-sm text-slate-600">
            Payments and advance set-offs, with the VAT and income tax withheld and their Mushak 6.6 certificates.
          </p>
        </div>
        {can(user.roles, "documents.draft") && (
          <Link href="/payments/new" className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">
            Pay a supplier
          </Link>
        )}
      </header>

      {payments.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-600">
          No supplier payments yet.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2">Voucher</th>
                <th className="px-4 py-2">Date</th>
                <th className="px-4 py-2">Supplier</th>
                <th className="px-4 py-2">Bills</th>
                <th className="px-4 py-2">Mushak 6.6</th>
                <th className="px-4 py-2 text-right">Total ৳</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {payments.map((payment) => (
                <tr key={payment.id} className={payment.reversedBy ? "text-slate-400" : ""}>
                  <td className="px-4 py-2 font-medium">
                    <Link href={`/vouchers/${payment.id}`} className="text-brand-700 hover:underline">
                      {payment.number ?? "Waiting for approval"}
                    </Link>
                    {payment.reversedBy && <span className="block text-xs">Reversed by {payment.reversedBy}</span>}
                  </td>
                  <td className="px-4 py-2 tabular-nums">{formatDate(payment.date)}</td>
                  <td className="px-4 py-2">{payment.supplier}</td>
                  <td className="px-4 py-2">{payment.bills || "Advance"}</td>
                  <td className="px-4 py-2">
                    {payment.vdsCertificate && (
                      <Link href={`/payments/vds/${payment.vdsCertificate.id}`} className="text-brand-700 hover:underline">
                        {payment.vdsCertificate.number}
                      </Link>
                    )}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatTaka(payment.total, { symbol: false })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
