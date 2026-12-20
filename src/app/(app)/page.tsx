import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Banknote, CalendarDays, Plus, TrendingUp, TriangleAlert } from "lucide-react";
import { ActivityList } from "@/components/activity-list";
import { DonutChart, SeriesChart } from "@/components/charts";
import { EmptyNote, FigureCard, pill, primaryButton, ProjectCard, SectionCard } from "@/components/figures";
import { CountUp, LiveBadge } from "@/components/live";
import { SERIES, topParts } from "@/lib/chart";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { shortDate } from "@/lib/date-labels";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import type { Lang, Translate } from "@/lib/i18n";
import { getT } from "@/lib/i18n-server";
import { formatTaka, toPaisa } from "@/lib/money";
import { can, canViewVouchers, projectAccess, type RoleName } from "@/lib/permissions";
import { addDays } from "@/lib/report-periods";
import { requireUser } from "@/lib/session";
import { runningProjects } from "@/modules/projects/costing";
import { recentActivity, trend } from "@/modules/reports/analytics";
import { dashboard, type DueItem } from "@/modules/reports/dashboard";
import { reminders } from "@/modules/reports/reminders";
import { profitAndLoss } from "@/modules/reports/statements";

export const metadata: Metadata = { title: "Dashboard" };

const KIND_LABELS: Record<string, string> = { CASH: "Cash", BANK: "Bank", WALLET: "Wallet" };
const PERIODS = [7, 30, 90, 180, 360];
const whole = (value: string) => formatTaka(value, { decimals: 0 });

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ denied?: string; days?: string }> }) {
  const user = await requireUser();
  const { lang, t } = await getT();
  const { denied, days: asked } = await searchParams;
  const today = toBusinessDate();
  const days = PERIODS.find((n) => String(n) === asked) ?? 30;

  return (
    <div className="space-y-6">
      {denied && (
        <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {t("Your role does not have access to that page. Ask an Admin if you need it.")}
        </p>
      )}
      {canViewVouchers(user.roles) ? (
        <BooksDashboard today={today} days={days} user={user} lang={lang} t={t} />
      ) : (
        <FieldDashboard user={user} today={today} t={t} />
      )}
    </div>
  );
}

/** The photo band at the top: who is signed in, the date and, for the accounts team, the total balance. */
function Hero({ name, today, t, children }: { name: string; today: string; t: Translate; children?: React.ReactNode }) {
  return (
    <header className="anim-rise relative overflow-hidden rounded-3xl bg-brand-900 text-white shadow-lift print:hidden">
      <Image src="/photos/slide-2.webp" alt="" fill unoptimized priority sizes="100vw" className="anim-drift object-cover object-[center_70%]" />
      <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-brand-900/95 via-brand-900/75 to-brand-900/25" />
      <div className="relative flex flex-wrap items-end justify-between gap-x-8 gap-y-6 p-6 sm:p-8">
        <div>
          <p className="text-sm font-medium text-amber-300">{t("Welcome back, {name}", { name })}</p>
          <h1 className="mt-1 text-2xl font-bold text-white sm:text-3xl">{t("Dashboard")}</h1>
          <p className="mt-4 flex flex-wrap items-center gap-2">
            <LiveBadge dark />
            <span className="inline-flex items-center gap-2 rounded-full bg-black/35 px-3 py-1.5 text-sm ring-1 ring-white/25">
              <CalendarDays aria-hidden="true" className="size-4 text-amber-300" />
              {t("Figures as on {date}", { date: formatDate(today) })}
            </span>
          </p>
        </div>
        {children}
      </div>
    </header>
  );
}

async function BooksDashboard({ today, days, user, lang, t }: { today: string; days: number; user: { id: string; name: string; roles: RoleName[] }; lang: Lang; t: Translate }) {
  const from = addDays(today, 1 - days);
  const bucket = days <= 30 ? "day" : days <= 90 ? "week" : "month";
  const [d, attention, pnl, points, projects, activity] = await Promise.all([
    dashboard(prisma, DEFAULT_COMPANY_ID, today),
    reminders(prisma, DEFAULT_COMPANY_ID, today, user),
    profitAndLoss(prisma, DEFAULT_COMPANY_ID, { from, to: today }, { compare: true }),
    trend(prisma, DEFAULT_COMPANY_ID, from, today, bucket),
    runningProjects(prisma, DEFAULT_COMPANY_ID, { today }),
    recentActivity(prisma, DEFAULT_COMPANY_ID, 7),
  ]);
  const values = (key: "revenue" | "costs" | "profit") => points.map((p) => Number(p[key]));
  const labels = points.map((p) => shortDate(p.key, bucket, lang));
  const costLines = [...pnl.directCosts.groups, ...pnl.operatingExpenses.groups].flatMap((g) => g.lines);
  const sum = (pick: "amount" | "previous") => Number(pnl.directCosts[pick]) + Number(pnl.operatingExpenses[pick]);
  const costs = sum("amount").toFixed(2);
  const costsBefore = sum("previous");
  const costsChange = costsBefore === 0 ? null : (((Number(costs) - costsBefore) / Math.abs(costsBefore)) * 100).toFixed(1);
  const against = (percent: string | null | undefined) =>
    percent == null
      ? t("Nothing to compare with before")
      : t("{percent}% on the period before", { percent: percent.startsWith("-") ? percent : `+${percent}` });
  // What is being worked on first, then what is planned.
  const order = ["RUNNING", "PLANNED", "COMMISSIONED"];
  const shown = [...projects].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status)).slice(0, 3);
  const reportLink = `/reports/profit-and-loss?from=${from}&to=${today}`;

  return (
    <>
      <Hero name={user.name} today={today} t={t}>
        <Link href="/banking" className="rounded-2xl bg-black/35 px-5 py-4 ring-1 ring-white/25 backdrop-blur-sm transition hover:bg-black/50">
          <p className="text-sm text-white/90">{t("Total balance")}</p>
          <p className="mt-0.5 text-3xl font-bold tabular-nums sm:text-4xl">
            <CountUp value={d.money.total} />
          </p>
          <p className="mt-1 text-sm text-white/80">{t("Cash, bank and wallets together")}</p>
        </Link>
      </Hero>

      {attention.length > 0 && (
        <section aria-label={t("Needs attention")} className="anim-rise rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4">
          <h2 className="flex items-center gap-2 text-base font-semibold text-amber-900">
            <TriangleAlert aria-hidden="true" className="size-4.5 text-amber-600" />
            {t("Needs attention")}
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
      {d.money.negative.length > 0 && (
        <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          {t("Below zero: {names}. A payment was probably recorded before the cash came in.", { names: d.money.negative.join(", ") })}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{t("The last {n} days", { n: days })}</h2>
        <nav aria-label={t("Period")} className="flex flex-wrap gap-2">
          {PERIODS.map((n) => (
            <Link key={n} href={n === 30 ? "/" : `/?days=${n}`} scroll={false} aria-current={n === days ? "true" : undefined} className={pill(n === days)}>
              {t("{n} days", { n })}
            </Link>
          ))}
        </nav>
      </div>

      <section className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <FigureCard
          icon={Banknote}
          tone="bg-brand-50 text-brand-500"
          label={t("Revenue")}
          value={pnl.income.amount}
          percent={pnl.income.change?.percent}
          note={against(pnl.income.change?.percent)}
          spark={{ values: values("revenue"), color: SERIES.revenue }}
          href={reportLink}
        />
        <FigureCard
          icon={ArrowUpRight}
          tone="bg-amber-50 text-amber-600"
          label={t("Costs")}
          value={costs}
          percent={costsChange}
          goodWhenUp={false}
          note={against(costsChange)}
          spark={{ values: values("costs"), color: SERIES.costs }}
          href={reportLink}
        />
        <FigureCard
          icon={TrendingUp}
          tone="bg-green-50 text-green-700"
          label={t("Profit")}
          value={pnl.netProfit.amount}
          note={t("{amount} in the period before", { amount: whole(pnl.netProfit.previous ?? "0") })}
          spark={{ values: values("profit"), color: SERIES.profit }}
          href={reportLink}
        />
      </section>

      <div className="stagger grid gap-4 lg:grid-cols-3">
        <SeriesChart
          kind="line"
          className="lg:col-span-2"
          title={t("Revenue, costs and profit")}
          note={t(bucket === "day" ? "Each day" : bucket === "week" ? "Each week" : "Each month")}
          labels={labels}
          series={[
            { name: t("Revenue"), color: SERIES.revenue, values: values("revenue") },
            { name: t("Costs"), color: SERIES.costs, values: values("costs") },
            { name: t("Profit"), color: SERIES.profit, values: values("profit") },
          ]}
        />
        <DonutChart
          title={t("Where the money went")}
          note={t("Costs by account")}
          parts={topParts(costLines.map((l) => ({ name: l.name, value: Number(l.amount) })), t("Other"))}
        />
      </div>

      {shown.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="text-xl font-bold">{t("Running projects")}</h2>
            <Link href="/projects" className="text-sm font-medium text-brand-500 hover:underline">
              {t("All projects")}
            </Link>
          </div>
          <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((p) => (
              <ProjectCard key={p.id} project={p} t={t} />
            ))}
          </div>
        </section>
      )}

      <div className="stagger grid gap-4 lg:grid-cols-2">
        <SectionCard title={t("What just happened")} href="/vouchers" link={t("All vouchers")}>
          <ActivityList items={activity} t={t} lang={lang} />
        </SectionCard>
        <div className="grid content-start gap-4">
          <SectionCard title={t("Balances today")} href="/banking" link={t("See all")}>
            {d.money.accounts.length === 0 ? (
              <EmptyNote>{t("No cash, bank or wallet accounts.")}</EmptyNote>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {d.money.accounts.map((m) => (
                  <li key={m.id} className="flex justify-between gap-3 py-2">
                    <Link href={`/banking/${m.id}`} className="min-w-0 truncate hover:underline">
                      {m.name} <span className="text-xs text-slate-600">{t(KIND_LABELS[m.kind])}</span>
                    </Link>
                    <span className={`shrink-0 font-medium tabular-nums ${toPaisa(m.balance) < 0n ? "text-red-700" : ""}`}>{formatTaka(m.balance)}</span>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
          <SectionCard title={t("Running projects with the lowest margin")}>
            {d.lowestMargin.length === 0 ? (
              <EmptyNote>{t("No running project has income or costs yet.")}</EmptyNote>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {d.lowestMargin.map((p) => (
                  <li key={p.id} className="flex justify-between gap-3 py-2">
                    <Link href={`/projects/${p.id}`} className="min-w-0 truncate hover:underline">
                      {p.code} {p.name}
                    </Link>
                    <span className={`shrink-0 font-medium tabular-nums ${p.margin.startsWith("-") ? "text-red-700" : ""}`}>
                      {p.marginPercent === null ? t("No revenue yet") : `${p.marginPercent}%`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
        <DueList incoming due={d.receivables} t={t} />
        <DueList due={d.payables} t={t} />
      </div>
    </>
  );
}

function DueList({ incoming = false, due, t }: { incoming?: boolean; due: { dueSoon: string; overdue: string; items: DueItem[] }; t: Translate }) {
  const Icon = incoming ? ArrowDownLeft : ArrowUpRight;
  return (
    <SectionCard title={t(incoming ? "Receivables due" : "Payables due")} href={incoming ? "/receivables" : "/payables"} link={t("See all")}>
      <p className="mb-2 flex items-center gap-2 text-sm text-slate-600">
        <Icon aria-hidden="true" className={`size-4 ${incoming ? "text-green-600" : "text-amber-600"}`} />
        {t("Next 7 days {soon}, overdue {late}", { soon: whole(due.dueSoon), late: whole(due.overdue) })}
      </p>
      {due.items.length === 0 ? (
        <EmptyNote>{t(incoming ? "Nothing due from customers this week." : "Nothing due to suppliers this week.")}</EmptyNote>
      ) : (
        <ul className="divide-y divide-slate-100 text-sm">
          {due.items.slice(0, 6).map((item) => (
            <li key={item.id} className="flex justify-between gap-3 py-2">
              <span className="min-w-0 truncate">
                <Link href={`${incoming ? "/invoices" : "/bills"}/${item.id}`} className="font-medium hover:underline">
                  {item.number}
                </Link>{" "}
                {item.party}
                <span className={`block text-xs ${item.overdue ? "text-amber-700" : "text-slate-600"}`}>
                  {t(item.overdue ? "Was due" : "Due")} {formatDate(fromDbDate(item.dueDate))}
                </span>
              </span>
              <span className="shrink-0 font-medium tabular-nums">{whole(item.amount)}</span>
            </li>
          ))}
          {due.items.length > 6 && <li className="py-2 text-xs text-slate-600">{t("and {n} more", { n: due.items.length - 6 })}</li>}
        </ul>
      )}
    </SectionCard>
  );
}

/** For project managers and others who do not work with the books. */
async function FieldDashboard({ user, today, t }: { user: { id: string; name: string; roles: RoleName[] }; today: string; t: Translate }) {
  const own = projectAccess(user.roles) === "own";
  const submits = can(user.roles, "expenses.submit");
  const projects = own ? await runningProjects(prisma, DEFAULT_COMPANY_ID, { today, managerId: user.id }) : [];
  const waiting = submits
    ? await prisma.expenseClaim.count({ where: { companyId: DEFAULT_COMPANY_ID, submittedById: user.id, status: { in: ["SUBMITTED", "APPROVED"] } } })
    : 0;
  return (
    <>
      <Hero name={user.name} today={today} t={t} />
      {submits && (
        <SectionCard title={t("Expenses")} href="/expenses" link={t("My expenses")}>
          <p className="text-sm text-slate-600">{waiting > 0 ? t("{n} of your claims waiting for approval.", { n: waiting }) : t("None of your claims is waiting.")}</p>
          <Link href="/expenses/new" className={`${primaryButton} mt-4`}>
            <Plus aria-hidden="true" className="size-4" />
            {t("New expense")}
          </Link>
        </SectionCard>
      )}
      {own && (
        <section>
          <h2 className="mb-3 text-xl font-bold">{t("Your running projects")}</h2>
          {projects.length === 0 ? (
            <EmptyNote>{t("No running projects.")}</EmptyNote>
          ) : (
            <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {projects.map((p) => (
                <ProjectCard key={p.id} project={p} t={t} />
              ))}
            </div>
          )}
        </section>
      )}
    </>
  );
}
