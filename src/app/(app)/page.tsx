import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, CalendarDays, FolderKanban, Landmark, TrendingUp, TriangleAlert, Wallet, type LucideIcon } from "lucide-react";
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

const card = "rounded-2xl border border-slate-200/80 bg-white p-5";
const stat = `${card} group transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-lift`;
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
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-green-700">Welcome back, {user.name.split(" ")[0]}</p>
          <h1 className="mt-1 text-2xl font-bold sm:text-3xl">Dashboard</h1>
        </div>
        <p className="flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-1.5 text-sm text-slate-600 shadow-card">
          <CalendarDays aria-hidden="true" className="size-4 text-brand-500" />
          Figures as on {formatDate(today)}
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
        <section aria-label="Needs attention" className="rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50 to-white px-5 py-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-amber-900">
            <span className="grid size-7 place-items-center rounded-lg bg-amber-400/20 text-amber-600">
              <TriangleAlert aria-hidden="true" className="size-4" />
            </span>
            Needs attention
          </h2>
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
        <Link href="/banking" className="brand-panel group relative overflow-hidden rounded-2xl p-5 text-white shadow-lift transition hover:-translate-y-0.5">
          <span aria-hidden="true" className="pointer-events-none absolute -top-10 -right-10 size-32 rounded-full bg-amber-400/25 blur-2xl" />
          <span className="relative flex items-center justify-between">
            <span className="text-sm font-medium text-brand-100">Cash, bank and wallets</span>
            <IconChip icon={Wallet} className="bg-white/15 text-amber-300" />
          </span>
          <p className="relative mt-3 text-2xl font-semibold tabular-nums sm:text-[1.7rem]">{formatTaka(d.money.total)}</p>
          <p className="relative mt-1 text-xs text-brand-200">Balances today, all accounts</p>
        </Link>
        <Link href="/receivables" className={stat}>
          <span className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-600">Receivables due</span>
            <IconChip icon={ArrowDownLeft} className="bg-green-50 text-green-600" />
          </span>
          <p className="mt-3 text-2xl font-semibold text-brand-800 tabular-nums sm:text-[1.7rem]">{formatTaka(d.receivables.dueSoon)}</p>
          <p className="mt-1 text-xs text-slate-500">
            Next 7 days
            {toPaisa(d.receivables.overdue) > 0n && <span className="text-amber-700">, plus {formatTaka(d.receivables.overdue)} overdue</span>}
          </p>
        </Link>
        <Link href="/payables" className={stat}>
          <span className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-600">Payables due</span>
            <IconChip icon={ArrowUpRight} className="bg-amber-50 text-amber-500" />
          </span>
          <p className="mt-3 text-2xl font-semibold text-brand-800 tabular-nums sm:text-[1.7rem]">{formatTaka(d.payables.dueSoon)}</p>
          <p className="mt-1 text-xs text-slate-500">
            Next 7 days
            {toPaisa(d.payables.overdue) > 0n && <span className="text-amber-700">, plus {formatTaka(d.payables.overdue)} overdue</span>}
          </p>
        </Link>
        <Link href={`/reports/profit-and-loss?from=${d.month.from}&to=${d.month.to}`} className={stat}>
          <span className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-600">This month</span>
            <IconChip icon={TrendingUp} className="bg-brand-50 text-brand-500" />
          </span>
          <p className={`mt-3 text-2xl font-semibold tabular-nums sm:text-[1.7rem] ${net < 0n ? "text-red-700" : "text-brand-800"}`}>{formatTaka(d.month.net)}</p>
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
          <SectionTitle icon={Landmark}>Balances today</SectionTitle>
          {d.money.accounts.length === 0 ? (
            <p className="mt-3 rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">No cash, bank or wallet accounts.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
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
          <div className="flex items-center justify-between gap-3">
            <SectionTitle icon={FolderKanban}>Running projects with the lowest margin</SectionTitle>
            <Link href="/projects" className="shrink-0 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-brand-100">
              All projects
            </Link>
          </div>
          {d.lowestMargin.length === 0 ? (
            <p className="mt-3 rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">No running project has income or costs yet.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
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

        <DueList icon={ArrowDownLeft} tone="text-green-600 bg-green-50" title="Customers to collect from" href="/receivables" items={d.receivables.items} link={(id) => `/invoices/${id}`} empty="Nothing due from customers this week." />
        <DueList icon={ArrowUpRight} tone="text-amber-500 bg-amber-50" title="Suppliers to pay" href="/payables" items={d.payables.items} link={(id) => `/bills/${id}`} empty="Nothing due to suppliers this week." />
      </div>
    </>
  );
}

function DueList({ icon, tone, title, href, items, link, empty }: { icon: LucideIcon; tone: string; title: string; href: string; items: DueItem[]; link: (id: string) => string; empty: string }) {
  return (
    <section className={card}>
      <div className="flex items-center justify-between gap-3">
        <SectionTitle icon={icon} tone={tone}>{title}</SectionTitle>
        <Link href={href} className="shrink-0 rounded-full bg-brand-50 px-2.5 py-1 text-xs font-medium text-brand-700 hover:bg-brand-100">
          Aging
        </Link>
      </div>
      {items.length === 0 ? (
        <p className="mt-3 rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">{empty}</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100 text-sm">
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
          <SectionTitle icon={Wallet}>Expenses</SectionTitle>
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
          <SectionTitle icon={FolderKanban}>Your running projects</SectionTitle>
          {projects.length === 0 ? (
            <p className="mt-3 rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">No running projects.</p>
          ) : (
            <ul className="mt-3 divide-y divide-slate-100 text-sm">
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

/** A rounded tile holding an icon, in one of the logo's colours. */
function IconChip({ icon: Icon, className }: { icon: LucideIcon; className: string }) {
  return (
    <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${className}`}>
      <Icon aria-hidden="true" className="size-4.5" strokeWidth={2} />
    </span>
  );
}

function SectionTitle({ icon: Icon, tone = "text-brand-500 bg-brand-50", children }: { icon: LucideIcon; tone?: string; children: React.ReactNode }) {
  return (
    <h2 className="flex items-center gap-2.5 text-sm font-semibold">
      <span className={`grid size-7 shrink-0 place-items-center rounded-lg ${tone}`}>
        <Icon aria-hidden="true" className="size-4" />
      </span>
      {children}
    </h2>
  );
}
