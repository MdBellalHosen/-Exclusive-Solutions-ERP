import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { formatTaka } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { listRecurringInvoices } from "@/modules/sales/recurring-invoices";
import { ContractButton } from "./contract-buttons";
import { AdminPurge } from "@/components/admin-controls";

export const metadata: Metadata = { title: "Recurring invoices" };

const EVERY: Record<number, string> = { 1: "Monthly", 3: "Every 3 months", 6: "Every 6 months", 12: "Yearly" };

export default async function RecurringInvoicesPage() {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const today = toBusinessDate();
  const contracts = await listRecurringInvoices(prisma, DEFAULT_COMPANY_ID);
  const due = contracts.filter((c) => c.active && c.nextDate <= today).length;
  const editable = can(user.roles, "documents.draft");

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/invoices" className="text-sm text-slate-600 underline">
            ← Invoices
          </Link>
          <h1 className="mt-2 text-2xl font-semibold">Recurring invoices</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            O&amp;M, maintenance and consultancy contracts billed every month, quarter, half year or year. Each night, and when you press the
            button, a draft invoice is made for each contract that is due, with the service period in its notes; check it and post it as
            usual. To add one, open an invoice you have entered for the contract and choose &ldquo;Bill this on a schedule&rdquo;.
          </p>
        </div>
        {editable && due > 0 && <ContractButton intent="generate" label={`Make ${due} due invoice${due === 1 ? "" : "s"} now`} primary />}
      </header>

      {contracts.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">No recurring invoices yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="text-left text-xs">
              <tr>
                <th className="px-3 py-2">Contract</th>
                <th className="px-3 py-2">Customer</th>
                <th className="px-3 py-2 text-right">Before VAT ৳</th>
                <th className="px-3 py-2">How often</th>
                <th className="px-3 py-2">Next invoice</th>
                <th className="px-3 py-2">Until</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {contracts.map((c) => (
                <tr key={c.id} className={c.active ? "" : "text-slate-400"}>
                  <td className="px-3 py-2">
                    {c.name}
                    <span className="block text-xs text-slate-500">
                      {c.project ? `${c.project} · ` : ""}Set up by {c.createdBy}
                      {c.lastInvoiceId && (
                        <>
                          {" · "}
                          <Link href={`/invoices/${c.lastInvoiceId}`} className="underline">
                            last invoice
                          </Link>
                        </>
                      )}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <Link href={`/customers/${c.customerId}`} className="hover:underline">
                      {c.customer}
                    </Link>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatTaka(c.valueBeforeVat, { symbol: false })}</td>
                  <td className="px-3 py-2">
                    {EVERY[c.everyMonths] ?? `Every ${c.everyMonths} months`}, day {c.dayOfMonth >= 29 ? `${c.dayOfMonth} (or month end)` : c.dayOfMonth}
                  </td>
                  <td className={`px-3 py-2 tabular-nums ${c.active && c.nextDate <= today ? "font-medium text-amber-800" : ""}`}>
                    {c.active ? formatDate(c.nextDate) : "Paused"}
                  </td>
                  <td className="px-3 py-2 tabular-nums">{c.endDate ? formatDate(c.endDate) : "—"}</td>
                  <td className="px-3 py-2 text-right">
                    {editable && <ContractButton intent={c.active ? "pause" : "resume"} id={c.id} label={c.active ? "Pause" : "Resume"} />}
                    {user.roles.includes("ADMIN") && (
                      <span className="ml-3 text-sm">
                        <AdminPurge kind="recurring_invoice" id={c.id} label={`"${c.name}"`} compact stay />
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
