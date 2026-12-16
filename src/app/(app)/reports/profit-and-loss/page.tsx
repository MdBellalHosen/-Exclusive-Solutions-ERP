import type { Metadata } from "next";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { profitAndLoss } from "@/modules/reports/statements";
import { requireReportReader } from "../guard";
import { queryString, readParams, type ReportSearch } from "../params";
import { ReportShell } from "../report-shell";
import { ResultRow, StatementTable } from "../statement-table";

export const metadata: Metadata = { title: "Profit and loss" };

export default async function ProfitAndLossPage({ searchParams }: { searchParams: Promise<ReportSearch> }) {
  await requireReportReader();
  const p = readParams(await searchParams);
  const pl = await profitAndLoss(prisma, DEFAULT_COMPANY_ID, p, { projectId: p.projectId, partyId: p.partyId, compare: p.compare });
  const compare = Boolean(pl.previousPeriod);
  const columns: [string, string] = [
    `${formatDate(p.from)} – ${formatDate(p.to)}`,
    pl.previousPeriod ? `${formatDate(pl.previousPeriod.from)} – ${formatDate(pl.previousPeriod.to)}` : "",
  ];
  const ledger = (accountId: string) => `/reports/general-ledger?${new URLSearchParams({ account: accountId, from: p.from, to: p.to, ...(p.projectId ? { project: p.projectId } : {}) })}`;

  return (
    <ReportShell
      title="Profit and loss"
      description="Did we make money in the period, overall or on one project? Income less direct project costs gives gross profit; less operating expenses, net profit before tax."
      fields={["range", "project", "party", "compare"]}
      values={{ from: p.from, to: p.to, project: p.projectId, party: p.partyId, compare: p.compare }}
      exportQuery={queryString("profit-and-loss", { from: p.from, to: p.to, project: p.projectId, party: p.partyId, compare: p.compare })}
    >
      <div className="space-y-3">
        <StatementTable title="Income" groups={pl.income.groups} total={{ label: "Total income", ...pl.income }} compare={compare} columns={columns} ledgerLink={ledger} />
        <StatementTable title="Direct costs" groups={pl.directCosts.groups} total={{ label: "Total direct costs", ...pl.directCosts }} compare={compare} columns={columns} ledgerLink={ledger} />
        <ResultRow label="Gross profit" {...pl.grossProfit} compare={compare} />
        <StatementTable title="Operating expenses" groups={pl.operatingExpenses.groups} total={{ label: "Total operating expenses", ...pl.operatingExpenses }} compare={compare} columns={columns} ledgerLink={ledger} />
        <ResultRow label="Net profit before tax" {...pl.netProfit} compare={compare} />
        {pl.netProfit.change?.percent && (
          <p className="text-sm text-slate-600">
            Net profit {pl.netProfit.change.amount.startsWith("-") ? "fell" : "rose"} {pl.netProfit.change.percent.replace("-", "")}% on the period before.
          </p>
        )}
      </div>
    </ReportShell>
  );
}
