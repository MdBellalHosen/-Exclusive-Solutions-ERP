import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { formatTaka, toPaisa } from "@/lib/money";
import { can, canViewVouchers, projectAccess, type RoleName } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { runningProjects } from "@/modules/projects/costing";
import { dashboard, type DueItem } from "@/modules/reports/dashboard";
import { reminders } from "@/modules/reports/reminders";

export const metadata: Metadata = { title: "Dashboard" };

const card = "rounded-xl border border-slate-200 bg-white p-5";
const KIND_LABELS: Record<string, string> = { CASH: "Cash", BANK: "Bank", WALLET: "Wallet" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  const user = await requireUser();
  const { denied } = await searchParams;
  const today = toBusinessDate();
  const books = canViewVouchers(user.roles);

  return (
    <div className="space-y-6">
      {denied && (
        <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Your role does not have access to that page. Ask an Admin if you need it.
        </p>
      )}
      <header>
        <h1 className="text-2xl font-bold sm:text-3xl">Dashboard</h1>
        <p className="mt-1 text-sm text-slate-600">
          Figures as on {formatDate(today)}, for {user.name}.
        </p>
      </header>
      {books ? <BooksDashboard today={today} user={user} /> : <FieldDashboard userId={user.id} roles={user.roles} today={today} />}
    </div>
  );
}

async function BooksDashboard({ today, user }: { today: string; user: { id: string; roles: RoleName[] } }) {
  const [d, attention] = await Promise.all([dashboard(prisma, DEFAULT_COMPANY_ID, today), reminders(prisma, DEFAULT_COMPANY_ID, today, user)]);
  const net = toPaisa(d.month.net);
  return (
    <>
      {attention.length > 0 && (
        <section aria-label="Needs attention" className="rounded-xl border border-amber-200 border-l-4 border-l-amber-400 bg-amber-50/70 px-5 py-4">
          <h2 className="text-sm font-semibold text-amber-900">Needs attention</h2>
          <ul className="mt-2 grid gap-x-8 gap-y-1.5 text-sm md:grid-cols-2">
            {attention.map((r) => (
              <li key={r.key} className="flex items-start gap-2">
                <span aria-hidden="true" className={`mt-1.5 size-2 shrink-0 rounded-full ${r.urgent ? "bg-red-600" : "bg-amber-500"}`} />
                <Link href={r.href} className={`hover:underline ${r.urgent ? "font-semibold text-red-700" : "text-slate-800"}`}>
                  {r.text}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section aria-label="Key figures" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Link href="/banking" className="rounded-xl bg-brand-600 p-5 text-white shadow-sm shadow-brand-900/20 hover:bg-brand-700">
          <p className="text-sm font-medium text-brand-100">Cash, bank and wallets</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums">{formatTaka(d.money.total)}</p>
          <p className="mt-1 text-xs text-brand-200">Balances today, all accounts</p>
        </Link>
        <Link href="/receivables" className={`${card} hover:border-brand-300 hover:bg-brand-50/40`}>
          <p className="text-sm font-medium text-slate-600">Receivables due</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums">{formatTaka(d.receivables.dueSoon)}</p>
          <p className="mt-1 text-xs text-slate-500">
            Next 7 days
            {toPaisa(d.receivables.overdue) > 0n && <span className="text-amber-700">, plus {formatTaka(d.receivables.overdue)} overdue</span>}
          </p>
        </Link>
        <Link href="/payables" className={`${card} hover:border-brand-300 hover:bg-brand-50/40`}>
          <p className="text-sm font-medium text-slate-600">Payables due</p>
          <p className="mt-2 text-2xl font-semibold tabular-nums">{formatTaka(d.payables.dueSoon)}</p>
          <p className="mt-1 text-xs text-slate-500">
            Next 7 days
            {toPaisa(d.payables.overdue) > 0n && <span className="text-amber-700">, plus {formatTaka(d.payables.overdue)} overdue</span>}
          </p>
        </Link>
        <Link href={`/reports/profit-and-loss?from=${d.month.from}&to=${d.month.to}`} className={`${card} hover:border-brand-300 hover:bg-brand-50/40`}>
          <p className="text-sm font-medium text-slate-600">This month</p>
          <p className={`mt-2 text-2xl font-semibold tabular-nums ${net < 0n ? "text-red-700" : ""}`}>{formatTaka(d.month.net)}</p>
          <p className="mt-1 text-xs text-slate-500">
            {formatTaka(d.month.income)} income less {formatTaka(d.month.expenses)} expenses
          </p>
        </Link>
      </section>

      {d.money.negative.length > 0 && (
        <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          Below zero: {d.money.negative.join(", ")}. A payment was probably recorded before the cash came in.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className={card}>
          <h2 className="text-sm font-semibold">Balances today</h2>
          {d.money.accounts.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">No cash, bank or wallet accounts.</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {d.money.accounts.map((m) => (
                <li key={m.id} className="flex justify-between py-2">
                  <Link href={`/banking/${m.id}`} className="hover:underline">
                    {m.name} <span className="text-xs text-slate-500">{KIND_LABELS[m.kind]}</span>
                  </Link>
                  <span className={`tabular-nums ${toPaisa(m.balance) < 0n ? "font-medium text-red-700" : ""}`}>{formatTaka(m.balance)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={card}>
          <div className="flex items-baseline justify-between">
            <h2 className="text-sm font-semibold">Running projects with the lowest margin</h2>
            <Link href="/projects" className="text-xs text-brand-700 hover:underline">
              All projects
            </Link>
          </div>
          {d.lowestMargin.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">No running project has income or costs yet.</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {d.lowestMargin.map((p) => (
                <li key={p.id} className="flex justify-between gap-3 py-2">
                  <Link href={`/projects/${p.id}`} className="min-w-0 truncate hover:underline">
                    {p.code} {p.name}
                  </Link>
                  <span className={`shrink-0 tabular-nums ${p.margin.startsWith("-") ? "font-medium text-red-700" : ""}`}>
                    {p.marginPercent === null ? "No revenue yet" : `${p.marginPercent}%`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <DueList title="Customers to collect from" href="/receivables" items={d.receivables.items} link={(id) => `/invoices/${id}`} empty="Nothing due from customers this week." />
        <DueList title="Suppliers to pay" href="/payables" items={d.payables.items} link={(id) => `/bills/${id}`} empty="Nothing due to suppliers this week." />
      </div>
    </>
  );
}

function DueList({ title, href, items, link, empty }: { title: string; href: string; items: DueItem[]; link: (id: string) => string; empty: string }) {
  return (
    <section className={card}>
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-semibold">{title}</h2>
        <Link href={href} className="text-xs text-brand-700 hover:underline">
          Aging
        </Link>
      </div>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">{empty}</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-100 text-sm">
          {items.slice(0, 8).map((item) => (
            <li key={item.id} className="flex justify-between gap-3 py-2">
              <span className="min-w-0 truncate">
                <Link href={link(item.id)} className="hover:underline">
                  {item.number}
                </Link>{" "}
                {item.party}
                <span className={`block text-xs ${item.overdue ? "text-amber-700" : "text-slate-500"}`}>
                  {item.overdue ? "Was due" : "Due"} {formatDate(fromDbDate(item.dueDate))}
                </span>
              </span>
              <span className="shrink-0 tabular-nums">{formatTaka(item.amount)}</span>
            </li>
          ))}
          {items.length > 8 && <li className="py-2 text-xs text-slate-500">and {items.length - 8} more</li>}
        </ul>
      )}
    </section>
  );
}

/** For project managers and others who do not work with the books. */
async function FieldDashboard({ userId, roles, today }: { userId: string; roles: RoleName[]; today: string }) {
  const own = projectAccess(roles) === "own";
  const projects = own ? await runningProjects(prisma, DEFAULT_COMPANY_ID, { today, sort: "margin", managerId: userId }) : [];
  const waiting = can(roles, "expenses.submit")
    ? await prisma.expenseClaim.count({
        where: { companyId: DEFAULT_COMPANY_ID, submittedById: userId, status: { in: ["SUBMITTED", "APPROVED"] } },
      })
    : 0;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {can(roles, "expenses.submit") && (
        <section className={card}>
          <h2 className="text-sm font-semibold">Expenses</h2>
          <p className="mt-2 text-sm text-slate-600">
            {waiting > 0 ? `${waiting} of your claims ${waiting === 1 ? "is" : "are"} waiting for approval.` : "None of your claims is waiting."}
          </p>
          <div className="mt-3 flex gap-2">
            <Link href="/expenses/new" className="rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">
              New expense
            </Link>
            <Link href="/expenses" className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700">
              My expenses
            </Link>
          </div>
        </section>
      )}
      {own && (
        <section className={card}>
          <h2 className="text-sm font-semibold">Your running projects</h2>
          {projects.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">No running projects.</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {projects.map((p) => (
                <li key={p.id} className="flex justify-between gap-3 py-2">
                  <Link href={`/projects/${p.id}`} className="min-w-0 truncate hover:underline">
                    {p.code} {p.name}
                  </Link>
                  <span className="shrink-0 tabular-nums text-slate-600">
                    {p.budgetUsedPercent === null ? "No budget" : `${p.budgetUsedPercent}% of budget`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
