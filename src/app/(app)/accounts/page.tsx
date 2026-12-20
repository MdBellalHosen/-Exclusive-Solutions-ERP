import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Banknote, Building2, ChevronLeft, ChevronRight, HardHat, Plus, TrendingUp, Wallet } from "lucide-react";
import { ActivityList } from "@/components/activity-list";
import { DonutChart, SeriesChart } from "@/components/charts";
import { FigureCard, PageHeader, primaryButton, SectionCard } from "@/components/figures";
import { LiveBadge } from "@/components/live";
import { SERIES, topParts } from "@/lib/chart";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { monthName, shortDate } from "@/lib/date-labels";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { getT } from "@/lib/i18n-server";
import { formatTaka, toPaisa } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { percentOf } from "@/lib/project-costing";
import { addDays } from "@/lib/report-periods";
import { requireUser } from "@/lib/session";
import { listMoneyAccounts } from "@/modules/banking/books";
import { recentActivity, trend } from "@/modules/reports/analytics";
import { profitAndLoss, type StatementGroup } from "@/modules/reports/statements";

export const metadata: Metadata = { title: "Accounts" };

/** The first day of the month `count` months from the one `date` is in. */
function monthStart(date: string, count = 0): string {
  const index = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1 + count;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}-01`;
}

const lines = (groups: StatementGroup[]) => groups.flatMap((g) => g.lines).map((l) => ({ name: l.name, value: Number(l.amount) }));

export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { lang, t } = await getT();
  const { month } = await searchParams;
  const today = toBusinessDate();
  const thisMonth = monthStart(today);
  const asked = month && /^20\d{2}-(0[1-9]|1[0-2])$/.test(month) ? `${month}-01` : thisMonth;
  const from = asked > thisMonth ? thisMonth : asked;
  const monthEnd = addDays(monthStart(from, 1), -1);
  const to = monthEnd > today ? today : monthEnd;

  const [pnl, year, daily, money, entries] = await Promise.all([
    profitAndLoss(prisma, DEFAULT_COMPANY_ID, { from, to }),
    trend(prisma, DEFAULT_COMPANY_ID, monthStart(from, -11), to, "month"),
    trend(prisma, DEFAULT_COMPANY_ID, from, to, "day"),
    listMoneyAccounts(prisma, DEFAULT_COMPANY_ID, today),
    recentActivity(prisma, DEFAULT_COMPANY_ID, 10, { from, to }),
  ]);
  const balance = money.reduce((sum, m) => sum + toPaisa(m.balance), 0n);
  const revenue = toPaisa(pnl.income.amount);
  const ofRevenue = (amount: string, otherwise: string) => {
    const percent = revenue > 0n ? percentOf(toPaisa(amount), revenue) : null;
    return percent === null ? otherwise : t("{percent}% of revenue", { percent });
  };
  const before = year[year.length - 2];
  const compared = (amount: string) => t("{amount} in {month}", { amount: formatTaka(amount, { decimals: 0 }), month: monthName(before.key, lang) });
  const loss = pnl.netProfit.amount.startsWith("-");
  const arrow = "grid size-10 place-items-center rounded-full border border-slate-200 bg-white text-slate-700 transition hover:border-brand-300";

  return (
    <div className="space-y-6">
      <PageHeader title={t("Accounts")} intro={t("The whole month's revenue, costs and profit, and where the money is now.")}>
        <LiveBadge />
        {can(user.roles, "documents.draft") && (
          <Link href="/vouchers/new" className={primaryButton}>
            <Plus aria-hidden="true" className="size-4" />
            {t("New voucher")}
          </Link>
        )}
      </PageHeader>

      <div className="flex flex-wrap items-center gap-3">
        <Link href={`/accounts?month=${monthStart(from, -1).slice(0, 7)}`} aria-label={t("Month before")} className={arrow}>
          <ChevronLeft aria-hidden="true" className="size-5" />
        </Link>
        <h2 className="min-w-44 text-center text-xl font-bold">{monthName(from, lang)}</h2>
        {from < thisMonth && (
          <Link href={`/accounts?month=${monthStart(from, 1).slice(0, 7)}`} aria-label={t("Month after")} className={arrow}>
            <ChevronRight aria-hidden="true" className="size-5" />
          </Link>
        )}
        <form className="ml-auto flex items-center gap-2">
          <input
            key={from}
            type="month"
            name="month"
            aria-label={t("Month")}
            defaultValue={from.slice(0, 7)}
            max={thisMonth.slice(0, 7)}
            className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm"
          />
          <button type="submit" className="rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:border-brand-300">
            {t("Show")}
          </button>
        </form>
      </div>

      <section className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <FigureCard
          icon={Banknote}
          tone="bg-brand-50 text-brand-500"
          label={t("Revenue")}
          value={pnl.income.amount}
          note={compared(before.revenue)}
        />
        <FigureCard
          icon={HardHat}
          tone="bg-amber-50 text-amber-600"
          label={t("Direct costs")}
          value={pnl.directCosts.amount}
          note={ofRevenue(pnl.directCosts.amount, t("Equipment, labour and site costs"))}
        />
        <FigureCard
          icon={Building2}
          tone="bg-amber-50 text-amber-600"
          label={t("Running expenses")}
          value={pnl.operatingExpenses.amount}
          note={ofRevenue(pnl.operatingExpenses.amount, t("Salaries, rent and the office"))}
        />
        <FigureCard
          icon={TrendingUp}
          tone={loss ? "bg-red-50 text-red-700" : "bg-green-50 text-green-700"}
          label={t(loss ? "Net loss" : "Net profit")}
          value={pnl.netProfit.amount}
          note={compared(before.profit)}
          href={`/reports/profit-and-loss?from=${from}&to=${to}`}
        />
        <FigureCard
          icon={Wallet}
          tone="bg-brand-50 text-brand-500"
          label={t("Total balance")}
          value={`${balance < 0n ? "-" : ""}${(balance < 0n ? -balance : balance) / 100n}`}
          note={t("Cash, bank and wallets together")}
          href="/banking"
        />
      </section>

      <div className="stagger grid gap-4 lg:grid-cols-2">
        <SeriesChart
          kind="bar"
          title={t("Twelve months")}
          note={t("Revenue against costs, month by month")}
          first={t("Month")}
          labels={year.map((p) => shortDate(p.key, "month", lang))}
          series={[
            { name: t("Revenue"), color: SERIES.revenue, values: year.map((p) => Number(p.revenue)) },
            { name: t("Costs"), color: SERIES.costs, values: year.map((p) => Number(p.costs)) },
          ]}
        />
        <SeriesChart
          kind="line"
          title={t("Balance through the month")}
          note={t("Cash, bank and wallets at the end of each day")}
          labels={daily.map((p) => shortDate(p.key, "day", lang))}
          series={[{ name: t("Balance"), color: SERIES.balance, values: daily.map((p) => Number(p.balance)) }]}
        />
        <DonutChart title={t("Where the revenue came from")} note={t("Revenue by account")} parts={topParts(lines(pnl.income.groups), t("Other"))} />
        <DonutChart
          title={t("Where the money went")}
          note={t("Costs by account")}
          parts={topParts(lines([...pnl.directCosts.groups, ...pnl.operatingExpenses.groups]), t("Other"))}
        />
        <SectionCard title={t("Balances today")} href="/banking" link={t("See all")}>
          <ul className="divide-y divide-slate-100 text-sm">
            {money
              .filter((m) => m.active || toPaisa(m.balance) !== 0n)
              .map((m) => (
                <li key={m.id} className="flex justify-between gap-3 py-2.5">
                  <Link href={`/banking/${m.id}`} className="min-w-0 truncate hover:underline">
                    {m.name}
                  </Link>
                  <span className={`shrink-0 font-semibold tabular-nums ${m.balance.startsWith("-") ? "text-red-700" : ""}`}>{formatTaka(m.balance)}</span>
                </li>
              ))}
          </ul>
        </SectionCard>
        <SectionCard title={t("Entries this month")} href={`/reports/profit-and-loss?from=${from}&to=${to}`} link={t("Full profit and loss")}>
          <ActivityList items={entries} t={t} lang={lang} />
        </SectionCard>
      </div>
    </div>
  );
}
