import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { formatTaka, sumAmounts } from "@/lib/money";
import { can, canViewVouchers, DEFAULT_APPROVAL_LIMIT } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { listClaims } from "@/modules/expenses/claims";
import { ClaimStatus, claimStatusLabel } from "./claim-status";

export const metadata: Metadata = { title: "Expenses" };

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const user = await requireUser();
  const submits = can(user.roles, "expenses.submit");
  const reviews = can(user.roles, "expenses.approve") || can(user.roles, "expenses.reviewOwnProjects");
  const seesAll = canViewVouchers(user.roles) || can(user.roles, "expenses.approve");
  if (!submits && !seesAll) redirect("/?denied=1");

  const views = [
    ...(reviews ? [{ key: "review" as const, label: "To approve" }] : []),
    ...(submits ? [{ key: "mine" as const, label: "My expenses" }] : []),
    ...(seesAll ? [{ key: "all" as const, label: "All claims" }] : []),
  ];
  const query = await searchParams;
  const view = (views.find((v) => v.key === query.view) ?? views[0])?.key ?? "all";
  const claims = await listClaims(prisma, DEFAULT_COMPANY_ID, view, user);
  const total = sumAmounts(claims.map((c) => c.amount.toString()));

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Expenses</h1>
          <p className="mt-1 text-sm text-slate-600">
            Site and office expenses with their receipts. The project manager approves first, then the accounts team;
            claims above {formatTaka(DEFAULT_APPROVAL_LIMIT)} also need an Admin. Approved claims post to the books on their own.
          </p>
        </div>
        {submits && (
          <Link href="/expenses/new" className="rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">
            New expense
          </Link>
        )}
      </header>

      <nav aria-label="Views" className="flex flex-wrap gap-2">
        {views.map((v) => (
          <Link
            key={v.key}
            href={`/expenses?view=${v.key}`}
            className={`rounded-full px-3 py-1 text-sm ${view === v.key ? "bg-slate-900 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"}`}
          >
            {v.label}
          </Link>
        ))}
      </nav>

      {claims.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">
          {view === "review" ? "Nothing is waiting for your approval." : "No expenses yet."}
        </p>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {claims.map((c) => {
            const needsManager = c.project?.managerId != null && c.project.managerId !== c.submittedById;
            return (
              <li key={c.id}>
                <Link href={`/expenses/${c.id}`} className="flex items-start justify-between gap-4 px-4 py-3 hover:bg-slate-50">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">{c.description}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {formatDate(fromDbDate(c.date))} · {c.expenseAccount.name}
                      {c.project ? ` · ${c.project.code}` : ""}
                      {view !== "mine" ? ` · ${c.employee?.name ?? c.submittedBy.name}` : ""}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-medium tabular-nums">{formatTaka(c.amount.toString())}</p>
                    <ClaimStatus status={c.status} label={claimStatusLabel(c.status, c.managerApprovedById !== null, needsManager)} />
                  </div>
                </Link>
              </li>
            );
          })}
          <li className="flex justify-between bg-slate-50 px-4 py-2 text-sm font-medium">
            <span>{claims.length} claims</span>
            <span className="tabular-nums">{formatTaka(total)}</span>
          </li>
        </ul>
      )}
    </div>
  );
}
