import type { Metadata } from "next";
import Link from "next/link";
import { CircleCheck, FileText, FolderKanban, Gauge, Plus } from "lucide-react";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { toBusinessDate } from "@/lib/fiscal-year";
import { prisma } from "@/lib/db";
import { getT } from "@/lib/i18n-server";
import { OTHER_COLOR, PARTS, SERIES } from "@/lib/chart";
import { shortDate } from "@/lib/date-labels";
import { DonutChart, SeriesChart } from "@/components/charts";
import { FigureCard, PageHeader, pill, primaryButton, ProjectCard } from "@/components/figures";
import { LiveBadge } from "@/components/live";
import { PROJECT_STATUS_LABELS } from "@/lib/labels";
import { formatTaka, sumAmounts, toPaisa } from "@/lib/money";
import { can, projectAccess } from "@/lib/permissions";
import { dayInMonth } from "@/lib/recurring";
import { requireUser } from "@/lib/session";
import { projectsWithFigures, type ProjectSort } from "@/modules/projects/costing";
import { projectTrend } from "@/modules/reports/analytics";

export const metadata: Metadata = { title: "Projects" };

/** The tabs, in order. A status keeps its colour however many of the others there are. */
const STATUSES = [
  ["RUNNING", PARTS[0]],
  ["PLANNED", PARTS[2]],
  ["COMMISSIONED", PARTS[1]],
  ["CLOSED", PARTS[3]],
  ["CANCELLED", OTHER_COLOR],
] as const;
const SORTS: [ProjectSort, string][] = [
  ["progress", "most finished"],
  ["margin", "lowest margin"],
  ["overdue", "most overdue"],
];
/** The most projects one bar chart has room for. */
const BARS = 12;

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ q?: string; view?: string; sort?: string }> }) {
  const user = await requireUser();
  const access = projectAccess(user.roles);
  if (access === "none") redirect("/?denied=1");
  const params = await searchParams;
  const q = params.q?.trim() ?? "";
  const view = STATUSES.find(([status]) => status.toLowerCase() === params.view)?.[0];
  const sort = SORTS.find(([key]) => key === params.sort)?.[0] ?? "progress";
  const { lang, t } = await getT();
  const today = toBusinessDate();

  const all = await projectsWithFigures(prisma, DEFAULT_COMPANY_ID, { today, sort, ...(access === "own" ? { managerId: user.id } : {}) });
  const count = (status: string) => all.filter((p) => p.status === status).length;
  const shown = all.filter(
    (p) => (!view || p.status === view) && (!q || [p.code, p.name, p.district, p.customer].some((text) => text?.toLowerCase().includes(q.toLowerCase()))),
  );

  const month = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7)) - 1 - 5;
  const months = shown.length === 0 ? [] : await projectTrend(prisma, DEFAULT_COMPANY_ID, shown.map((p) => p.id), dayInMonth(Math.floor(month / 12), (month % 12) + 1, 1), today);

  const active = all.filter((p) => p.status === "PLANNED" || p.status === "RUNNING");
  const average = active.length === 0 ? 0 : Math.round(active.reduce((sum, p) => sum + p.progress, 0) / active.length);
  const signed = all.filter((p) => p.status !== "CANCELLED");
  const capacity = signed.reduce((sum, p) => sum + (p.capacityKw ?? 0), 0);
  const bars = shown.slice(0, BARS);
  const codes = bars.map((p) => p.code);
  const barNote = (text: string) => (shown.length > BARS ? t("The first {n} of the projects shown", { n: BARS }) : t(text));
  const link = (to: { view?: string; sort?: string }) => {
    const query = new URLSearchParams({ ...(view ? { view: view.toLowerCase() } : {}), ...(sort !== "progress" ? { sort } : {}), ...(q ? { q } : {}), ...to });
    if (!query.get("view")) query.delete("view");
    return query.size ? `/projects?${query}` : "/projects";
  };

  return (
    <div className="space-y-6">
      <PageHeader title={t("Projects")} intro={t(access === "own" ? "The projects you manage." : "Solar projects with their progress, budgets and profit.")}>
        <LiveBadge />
        {can(user.roles, "documents.draft") && (
          <Link href="/projects/new" className={primaryButton}>
            <Plus aria-hidden="true" className="size-4" />
            {t("New project")}
          </Link>
        )}
      </PageHeader>

      <section className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <FigureCard icon={FolderKanban} tone="bg-green-50 text-green-700" label={t("Running projects")} text={String(count("RUNNING"))} note={t("{n} more planned", { n: count("PLANNED") })} />
        <FigureCard
          icon={CircleCheck}
          tone="bg-brand-50 text-brand-500"
          label={t("Finished projects")}
          text={String(count("CLOSED") + count("COMMISSIONED"))}
          note={t("{closed} closed, {commissioned} commissioned", { closed: count("CLOSED"), commissioned: count("COMMISSIONED") })}
        />
        <FigureCard icon={Gauge} tone="bg-amber-50 text-amber-600" label={t("Average progress")} text={`${average}%`} note={t("Of projects planned or running")} />
        <FigureCard icon={FileText} tone="bg-brand-50 text-brand-500" label={t("Contract value")} value={sumAmounts(signed.map((p) => p.contractValue))} note={t("{n} kW in all", { n: Number(capacity.toFixed(1)) })} />
      </section>

      <nav aria-label={t("Projects by status")} className="flex flex-wrap items-center gap-2">
        <Link href={link({ view: "" })} aria-current={view ? undefined : "page"} className={pill(!view)}>
          {t("All projects")} ({all.length})
        </Link>
        {STATUSES.map(([status]) => (
          <Link key={status} href={link({ view: status.toLowerCase() })} aria-current={view === status ? "page" : undefined} className={pill(view === status)}>
            {t(PROJECT_STATUS_LABELS[status])} ({count(status)})
          </Link>
        ))}
      </nav>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <form className="flex w-full max-w-md gap-2" role="search">
          <input name="q" defaultValue={q} placeholder={t("Search by code, name or district")} aria-label={t("Search by code, name or district")} className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          {view && <input type="hidden" name="view" value={view.toLowerCase()} />}
          {sort !== "progress" && <input type="hidden" name="sort" value={sort} />}
          <button type="submit" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm">
            {t("Search")}
          </button>
        </form>
        <p className="flex flex-wrap gap-x-3 text-sm text-slate-600">
          {t("Sort by")}
          {SORTS.map(([key, label]) => (
            <Link key={key} href={link({ sort: key })} className={sort === key ? "font-medium text-slate-900" : "underline"}>
              {t(label)}
            </Link>
          ))}
        </p>
      </div>

      {shown.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-600">
          {t(q ? "No projects match that search." : view ? "No projects with this status." : "No projects yet.")}
        </p>
      ) : (
        <>
          <div className="stagger grid gap-4 lg:grid-cols-3">
            <SeriesChart
              kind="bar"
              percent
              className="lg:col-span-2"
              title={t("How much of each project is done")}
              note={barNote("Set by the project manager or the accounts team")}
              first={t("Project")}
              labels={codes}
              series={[{ name: t("Work done"), color: PARTS[0], values: bars.map((p) => p.progress) }]}
            />
            <DonutChart
              count
              title={t("Projects by status")}
              note={t("All projects together")}
              parts={STATUSES.map(([status, color]) => ({ name: t(PROJECT_STATUS_LABELS[status]), value: count(status), color })).filter((p) => p.value > 0)}
            />
          </div>

          <section className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {shown.map((p) => (
              <ProjectCard key={p.id} project={p} t={t} />
            ))}
          </section>

          <div className="stagger grid gap-4 xl:grid-cols-2">
            <SeriesChart
              kind="line"
              title={t("Project revenue and costs by month")}
              note={t("The last six months, for the projects shown")}
              labels={months.map((m) => shortDate(m.key, "month", lang))}
              series={[
                { name: t("Revenue"), color: SERIES.revenue, values: months.map((m) => Number(m.revenue)) },
                { name: t("Costs"), color: SERIES.costs, values: months.map((m) => Number(m.costs)) },
              ]}
            />
            <SeriesChart
              kind="bar"
              title={t("Revenue against cost")}
              note={barNote("Each project so far")}
              first={t("Project")}
              labels={codes}
              series={[
                { name: t("Revenue"), color: SERIES.revenue, values: bars.map((p) => Number(p.revenue)) },
                { name: t("Costs"), color: SERIES.costs, values: bars.map((p) => Number(p.cost)) },
              ]}
            />
          </div>

        <h2 className="text-xl font-bold">{t("The numbers")}</h2>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[1040px] text-sm">
            <thead className="text-left text-xs">
              <tr>
                <th className="px-4 py-2">{t("Project")}</th>
                <th className="px-4 py-2">{t("Status")}</th>
                <th className="px-4 py-2 text-right">{t("Work done")}</th>
                <th className="px-4 py-2 text-right">{t("Contract")} ৳</th>
                <th className="px-4 py-2 text-right">{t("Billed")} ৳</th>
                <th className="px-4 py-2 text-right">{t("Cost")} ৳</th>
                <th className="px-4 py-2 text-right">{t("Margin")}</th>
                <th className="px-4 py-2 text-right">{t("Budget used")}</th>
                <th className="px-4 py-2 text-right">{t("Overdue")} ৳</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2">
                    <Link href={`/projects/${p.id}`} className="font-medium text-brand-700 hover:underline">
                      {p.code}
                    </Link>{" "}
                    <span className="text-slate-700">{p.name}</span>
                    {p.customer && <span className="block text-xs text-slate-500">{p.customer}</span>}
                  </td>
                  <td className="px-4 py-2">{t(PROJECT_STATUS_LABELS[p.status])}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{p.progress}%</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatTaka(p.contractValue, { symbol: false })}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatTaka(p.revenue, { symbol: false })}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatTaka(p.cost, { symbol: false })}</td>
                  <td className={`px-4 py-2 text-right tabular-nums ${p.margin.startsWith("-") ? "font-medium text-red-700" : ""}`}>
                    {p.marginPercent === null ? (toPaisa(p.cost) > 0n ? t("No revenue yet") : "—") : `${p.marginPercent}%`}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{p.budgetUsedPercent === null ? t("No budget") : `${p.budgetUsedPercent}%`}</td>
                  <td className={`px-4 py-2 text-right tabular-nums ${toPaisa(p.overdue) > 0n ? "font-medium text-amber-800" : ""}`}>
                    {toPaisa(p.overdue) > 0n ? formatTaka(p.overdue, { symbol: false }) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </div>
  );
}
