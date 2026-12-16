import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { goLiveChecklist, listBooksChecks } from "@/modules/setup/go-live";
import { KIND_LABELS } from "./labels";
import { SignOffForm } from "./sign-off-form";

export const metadata: Metadata = { title: "Go-live" };

export default async function GoLivePage() {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const [checklist, checks] = await Promise.all([goLiveChecklist(prisma, DEFAULT_COMPANY_ID), listBooksChecks(prisma, DEFAULT_COMPANY_ID)]);
  const done = checklist.items.filter((i) => i.ok).length;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Go-live</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            The system replaces the old books once the opening balances agree with them and the accounts team signs off after testing.
            Then run both side by side for a month: when the trial balance, bank balances and receivables agree at month end, the old books
            can be switched off.
          </p>
        </div>
        <Link href="/go-live/compare" className="rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">
          Compare with the old books
        </Link>
      </header>

      <section className={`rounded-lg border p-4 ${checklist.live ? "border-green-200 bg-green-50" : "border-slate-200 bg-white"}`}>
        <p className="text-lg font-semibold">{checklist.live ? "Ready: signed off for go-live." : `${done} of ${checklist.items.length} done`}</p>
        {checklist.date && <p className="text-sm text-slate-600">Go-live date {formatDate(checklist.date)}</p>}
      </section>

      <ol className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
        {checklist.items.map((item) => (
          <li key={item.key} className="flex items-start gap-3 px-4 py-3">
            <span
              aria-label={item.ok ? "Done" : "Not done"}
              className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${item.ok ? "bg-green-600 text-white" : item.required ? "bg-slate-200 text-slate-600" : "bg-slate-100 text-slate-400"}`}
            >
              {item.ok ? "✓" : ""}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                {item.label}
                {!item.required && <span className="ml-2 text-xs font-normal text-slate-500">recommended</span>}
              </p>
              <p className="text-sm text-slate-600">{item.detail}</p>
            </div>
            {!item.ok && item.key !== "signoff" && (
              <Link href={item.href} className="shrink-0 text-sm text-brand-700 hover:underline">
                Fix
              </Link>
            )}
          </li>
        ))}
      </ol>

      {can(user.roles, "documents.post") && (
        <section id="sign-off" className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-lg font-semibold">Sign off</h2>
          <p className="text-sm text-slate-600">
            {checklist.readyToSign
              ? "Everything required is ticked. Sign once you have tested the system with real documents."
              : "This opens once every required item above is ticked."}
          </p>
          {checklist.signoffs.length > 0 && (
            <ul className="text-sm text-slate-700">
              {checklist.signoffs.map((s) => (
                <li key={s.user.id}>
                  ✓ {s.user.name}, {s.createdAt.toLocaleString("en-GB", { timeZone: "Asia/Dhaka", dateStyle: "medium" })}
                  {s.note ? `: ${s.note}` : ""}
                </li>
              ))}
            </ul>
          )}
          <SignOffForm ready={checklist.readyToSign} signed={checklist.signoffs.some((s) => s.user.id === user.id)} />
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Comparisons with the old books</h2>
        {checks.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-6 text-center text-sm text-slate-500">None yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
            {checks.map((check) => (
              <li key={check.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2">
                <Link href={`/go-live/checks/${check.id}`} className="text-brand-700 hover:underline">
                  {KIND_LABELS[check.kind]} on {formatDate(fromDbDate(check.asOf))}
                  {check.openingOnly ? " (opening)" : ""}
                </Link>
                <span className={check.differences === 0 ? "text-green-700" : "text-red-700"}>
                  {check.differences === 0 ? "Agrees" : `${check.differences} differences`} · {check.createdBy.name}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
