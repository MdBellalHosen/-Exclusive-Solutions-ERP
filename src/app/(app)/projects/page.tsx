import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { toBusinessDate } from "@/lib/fiscal-year";
import { prisma } from "@/lib/db";
import { PROJECT_STATUS_LABELS, PROJECT_TYPE_LABELS } from "@/lib/labels";
import { formatTaka, toPaisa } from "@/lib/money";
import { can, projectAccess } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { runningProjects } from "@/modules/projects/costing";
import { listProjects } from "@/modules/projects/projects";

export const metadata: Metadata = { title: "Projects" };

function capacityText(kw: { toString(): string } | null, kwh: { toString(): string } | null): string {
  const parts = [kw ? `${Number(kw.toString())} kW` : "", kwh ? `${Number(kwh.toString())} kWh` : ""].filter(Boolean);
  return parts.join(" + ");
}

const tab = (active: boolean) =>
  `rounded-full px-3 py-1 text-sm ${active ? "bg-slate-900 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"}`;

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; view?: string; sort?: string }>;
}) {
  const user = await requireUser();
  const access = projectAccess(user.roles);
  if (access === "none") redirect("/?denied=1");
  const { q, view: viewParam, sort: sortParam } = await searchParams;
  const view = viewParam === "all" || q ? "all" : "running";
  const sort = sortParam === "overdue" ? "overdue" : "margin";
  const mine = access === "own" ? { managerId: user.id } : {};
  const [projects, running] = await Promise.all([
    view === "all" ? listProjects(prisma, DEFAULT_COMPANY_ID, { search: q, ...mine }) : [],
    view === "running" ? runningProjects(prisma, DEFAULT_COMPANY_ID, { today: toBusinessDate(), sort, ...mine }) : [],
  ]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Projects</h1>
          <p className="mt-1 text-sm text-slate-600">
            {access === "own"
              ? "The projects you manage."
              : "Solar projects with their budgets, profit and billing milestones."}
          </p>
        </div>
        {can(user.roles, "documents.draft") && (
          <Link href="/projects/new" className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">
            New project
          </Link>
        )}
      </header>

      <nav aria-label="Views" className="flex flex-wrap items-center gap-2">
        <Link href="/projects" className={tab(view === "running")}>
          Running
        </Link>
        <Link href="/projects?view=all" className={tab(view === "all")}>
          All projects
        </Link>
        {view === "running" && (
          <span className="ml-2 text-sm text-slate-500">
            Sort by{" "}
            <Link href="/projects?sort=margin" className={sort === "margin" ? "font-medium text-slate-900" : "underline"}>
              lowest margin
            </Link>{" "}
            ·{" "}
            <Link href="/projects?sort=overdue" className={sort === "overdue" ? "font-medium text-slate-900" : "underline"}>
              most overdue
            </Link>
          </span>
        )}
      </nav>

      {view === "running" &&
        (running.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-600">
            No running projects.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-2">Project</th>
                  <th className="px-4 py-2 text-right">Contract ৳</th>
                  <th className="px-4 py-2 text-right">Billed ৳</th>
                  <th className="px-4 py-2 text-right">Cost ৳</th>
                  <th className="px-4 py-2 text-right">Margin</th>
                  <th className="px-4 py-2 text-right">Budget used</th>
                  <th className="px-4 py-2 text-right">Overdue ৳</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {running.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2">
                      <Link href={`/projects/${p.id}`} className="font-medium text-brand-700 hover:underline">
                        {p.code}
                      </Link>{" "}
                      <span className="text-slate-700">{p.name}</span>
                      {p.customer && <span className="block text-xs text-slate-500">{p.customer}</span>}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatTaka(p.contractValue, { symbol: false })}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatTaka(p.revenue, { symbol: false })}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{formatTaka(p.cost, { symbol: false })}</td>
                    <td className={`px-4 py-2 text-right tabular-nums ${p.margin.startsWith("-") ? "font-medium text-red-700" : ""}`}>
                      {p.marginPercent === null ? (toPaisa(p.cost) > 0n ? "No revenue yet" : "—") : `${p.marginPercent}%`}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">{p.budgetUsedPercent === null ? "No budget" : `${p.budgetUsedPercent}%`}</td>
                    <td className={`px-4 py-2 text-right tabular-nums ${toPaisa(p.overdue) > 0n ? "font-medium text-amber-800" : ""}`}>
                      {toPaisa(p.overdue) > 0n ? formatTaka(p.overdue, { symbol: false }) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}

      {view === "all" && (
      <form className="flex max-w-md gap-2" role="search">
        <input
          name="q"
          defaultValue={q}
          placeholder="Search by code, name or district"
          aria-label="Search projects"
          className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        <input type="hidden" name="view" value="all" />
        <button type="submit" className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm">
          Search
        </button>
      </form>
      )}

      {view === "all" && (projects.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-600">
          {q ? "No projects match that search." : "No projects yet."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2">Project</th>
                <th className="px-4 py-2">Customer</th>
                <th className="px-4 py-2">Type</th>
                <th className="px-4 py-2">Capacity</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2 text-right">Contract ৳</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {projects.map((project) => (
                <tr key={project.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2">
                    <Link href={`/projects/${project.id}`} className="font-medium text-brand-700 hover:underline">
                      {project.code}
                    </Link>{" "}
                    <span className="text-slate-700">{project.name}</span>
                  </td>
                  <td className="px-4 py-2">{project.customer?.name ?? ""}</td>
                  <td className="px-4 py-2">{PROJECT_TYPE_LABELS[project.type]}</td>
                  <td className="px-4 py-2 tabular-nums">{capacityText(project.capacityKw, project.capacityKwh)}</td>
                  <td className="px-4 py-2">{PROJECT_STATUS_LABELS[project.status]}</td>
                  <td className="px-4 py-2 text-right tabular-nums">
                    {formatTaka(project.contractValue.toString(), { symbol: false })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </div>
  );
}
