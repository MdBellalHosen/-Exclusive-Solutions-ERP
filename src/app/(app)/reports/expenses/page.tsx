import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { expensesByCategory } from "@/modules/reports/statements";
import { requireReportReader } from "../guard";
import { queryString, readParams, type ReportSearch } from "../params";
import { Empty, money, num, ReportShell, td, th } from "../report-shell";

export const metadata: Metadata = { title: "Expenses by category" };

export default async function ExpensesReportPage({ searchParams }: { searchParams: Promise<ReportSearch> }) {
  await requireReportReader();
  const p = readParams(await searchParams);
  const report = await expensesByCategory(prisma, DEFAULT_COMPANY_ID, p, { projectId: p.projectId, partyId: p.partyId, compare: p.compare });
  const compare = Boolean(report.previousPeriod);
  const ledger = (accountId: string) => `/reports/general-ledger?${new URLSearchParams({ account: accountId, from: p.from, to: p.to, ...(p.projectId ? { project: p.projectId } : {}) })}`;

  return (
    <ReportShell
      title="Expenses by category"
      description="Where the money goes: every cost and expense account, its share of the total, and how it compares with the period before."
      fields={["range", "project", "party", "compare"]}
      values={{ from: p.from, to: p.to, project: p.projectId, party: p.partyId, compare: p.compare }}
      exportQuery={queryString("expenses", { from: p.from, to: p.to, project: p.projectId, party: p.partyId, compare: p.compare })}
    >
      {report.groups.length === 0 ? (
        <Empty text="No expenses posted in this period." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className={th}>Category</th>
                <th className={`${th} text-right`}>{`${formatDate(p.from)} – ${formatDate(p.to)}`}</th>
                <th className={`${th} text-right`}>Share</th>
                {compare && <th className={`${th} text-right`}>Period before</th>}
                {compare && <th className={`${th} text-right`}>Change</th>}
              </tr>
            </thead>
            <tbody>
              {report.groups.map((group) => (
                <GroupRows key={group.code} group={group} compare={compare} ledger={ledger} />
              ))}
            </tbody>
            <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
              <tr>
                <td className={td}>Total</td>
                <td className={num}>{money(report.total)}</td>
                <td className={num}>100%</td>
                {compare && <td className={num}>{money(report.previous)}</td>}
                {compare && <td className={num}>{report.change?.percent ? `${report.change.percent}%` : "—"}</td>}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </ReportShell>
  );
}

type Group = Awaited<ReturnType<typeof expensesByCategory>>["groups"][number];

function GroupRows({ group, compare, ledger }: { group: Group; compare: boolean; ledger: (id: string) => string }) {
  return (
    <>
      <tr className="border-t border-slate-200 font-medium text-slate-700">
        <td className={td}>{group.name}</td>
        <td className={num}>{money(group.total)}</td>
        <td className={num}>{group.share ? `${group.share}%` : ""}</td>
        {compare && <td className={num}>{money(group.previous)}</td>}
        {compare && <td />}
      </tr>
      {group.lines.map((line) => (
        <tr key={line.accountId} className="hover:bg-slate-50">
          <td className={`${td} pl-6`}>
            <span className="tabular-nums text-slate-500">{line.code}</span>{" "}
            <Link href={ledger(line.accountId)} className="hover:underline">
              {line.name}
            </Link>
          </td>
          <td className={num}>{money(line.amount)}</td>
          <td className={num}>{line.share ? `${line.share}%` : ""}</td>
          {compare && <td className={num}>{money(line.previous)}</td>}
          {compare && (
            <td className={`${num} ${line.change?.amount.startsWith("-") ? "text-green-700" : line.change && line.change.amount !== "0.00" ? "text-red-700" : ""}`}>
              {line.change?.percent ? `${line.change.percent}%` : line.change && line.change.amount !== "0.00" ? "New" : "—"}
            </td>
          )}
        </tr>
      ))}
    </>
  );
}
