import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { VOUCHER_TYPE_LABELS } from "@/lib/labels";
import { formatTaka } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { listRecurring } from "@/modules/ledger/recurring";
import { RecurringButton } from "./recurring-buttons";
import { AdminPurge } from "@/components/admin-controls";

export const metadata: Metadata = { title: "Recurring vouchers" };

export default async function RecurringPage() {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const today = toBusinessDate();
  const templates = await listRecurring(prisma, DEFAULT_COMPANY_ID);
  const due = templates.filter((t) => t.active && t.nextDate <= today).length;
  const editable = can(user.roles, "documents.draft");

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/vouchers" className="text-sm text-slate-600 underline">
            ← Vouchers
          </Link>
          <h1 className="mt-2 text-2xl font-semibold">Recurring vouchers</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            Monthly entries such as rent, salaries and depreciation. Each night, and when you press the button, a draft is made for each one
            that is due; check it and post it as usual. To add one, open a voucher you have entered and choose &ldquo;Repeat this voucher every
            month&rdquo;.
          </p>
        </div>
        {editable && due > 0 && <RecurringButton intent="generate" label={`Make ${due} due draft${due === 1 ? "" : "s"} now`} primary />}
      </header>

      {templates.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">No recurring vouchers yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="text-left text-xs">
              <tr>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2 text-right">Amount ৳</th>
                <th className="px-3 py-2">Day</th>
                <th className="px-3 py-2">Next draft</th>
                <th className="px-3 py-2">Until</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {templates.map((t) => (
                <tr key={t.id} className={t.active ? "" : "text-slate-400"}>
                  <td className="px-3 py-2">
                    {t.name}
                    <span className="block text-xs text-slate-500">
                      Set up by {t.createdBy}
                      {t.lastVoucherId && (
                        <>
                          {" · "}
                          <Link href={`/vouchers/${t.lastVoucherId}`} className="underline">
                            last draft
                          </Link>
                        </>
                      )}
                    </span>
                  </td>
                  <td className="px-3 py-2">{VOUCHER_TYPE_LABELS[t.type]}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatTaka(t.amount, { symbol: false })}</td>
                  <td className="px-3 py-2 tabular-nums">{t.dayOfMonth >= 29 ? `${t.dayOfMonth} (or month end)` : t.dayOfMonth}</td>
                  <td className={`px-3 py-2 tabular-nums ${t.active && t.nextDate <= today ? "font-medium text-amber-800" : ""}`}>
                    {t.active ? formatDate(t.nextDate) : "Paused"}
                  </td>
                  <td className="px-3 py-2 tabular-nums">{t.endDate ? formatDate(t.endDate) : "—"}</td>
                  <td className="px-3 py-2 text-right">
                    {editable && <RecurringButton intent={t.active ? "pause" : "resume"} id={t.id} label={t.active ? "Pause" : "Resume"} />}
                    {user.roles.includes("ADMIN") && (
                      <span className="ml-3 text-sm">
                        <AdminPurge kind="recurring_voucher" id={t.id} label={`"${t.name}"`} compact stay />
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
