import type { Metadata } from "next";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { balanceSheet } from "@/modules/reports/statements";
import { requireReportReader } from "../guard";
import { queryString, readParams, type ReportSearch } from "../params";
import { ReportShell } from "../report-shell";
import { ResultRow, StatementTable } from "../statement-table";

export const metadata: Metadata = { title: "Balance sheet" };

export default async function BalanceSheetPage({ searchParams }: { searchParams: Promise<ReportSearch> }) {
  await requireReportReader();
  const p = readParams(await searchParams);
  const bs = await balanceSheet(prisma, DEFAULT_COMPANY_ID, p.asOf, p.compareAsOf);
  const compare = Boolean(bs.compareAsOf);
  const columns: [string, string] = [formatDate(bs.asOf), bs.compareAsOf ? formatDate(bs.compareAsOf) : ""];

  return (
    <ReportShell
      title="Balance sheet"
      description="What the company owns and owes on a date. Profit not yet closed to retained earnings shows inside equity, this fiscal year's apart from earlier years'."
      fields={["asOf", "compareAsOf"]}
      values={{ asOf: p.asOf, compareAsOf: p.compareAsOf }}
      exportQuery={queryString("balance-sheet", { asOf: p.asOf, compareAsOf: p.compareAsOf })}
    >
      <div className="space-y-3">
        {!bs.balanced && <p className="font-medium text-red-700">Assets do not equal liabilities and equity. Tell your Admin.</p>}
        <StatementTable title="Assets" groups={bs.assets.groups} total={{ label: "Total assets", ...bs.assets }} compare={compare} columns={columns} />
        <StatementTable title="Liabilities" groups={bs.liabilities.groups} total={{ label: "Total liabilities", ...bs.liabilities }} compare={compare} columns={columns} />
        <StatementTable
          title="Equity"
          groups={bs.equity.groups}
          extraRows={[
            { label: "Profit of earlier years, not yet closed", ...bs.equity.profitEarlierYears },
            { label: `Profit for ${bs.equity.fiscalYear} to date`, ...bs.equity.profitThisYear },
          ]}
          total={{ label: "Total equity", amount: bs.equity.amount, previous: bs.equity.previous }}
          compare={compare}
          columns={columns}
        />
        <ResultRow label="Liabilities and equity" {...bs.liabilitiesAndEquity} compare={compare} />
      </div>
    </ReportShell>
  );
}
