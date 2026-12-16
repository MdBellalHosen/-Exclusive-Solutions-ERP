import type { Metadata } from "next";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { cashFlow } from "@/modules/reports/statements";
import { requireReportReader } from "../guard";
import { queryString, readParams, type ReportSearch } from "../params";
import { money, num, ReportShell, td } from "../report-shell";

export const metadata: Metadata = { title: "Cash flow" };

const SECTION_LABELS = { OPERATING: "Operating activities", INVESTING: "Investing activities", FINANCING: "Financing activities" } as const;

export default async function CashFlowPage({ searchParams }: { searchParams: Promise<ReportSearch> }) {
  await requireReportReader();
  const p = readParams(await searchParams);
  const cf = await cashFlow(prisma, DEFAULT_COMPANY_ID, p);

  return (
    <ReportShell
      title="Cash flow statement"
      description="Where cash came from and where it went, across every cash box, bank account and wallet (direct method). Transfers between your own accounts are left out."
      fields={["range"]}
      values={{ from: p.from, to: p.to }}
      exportQuery={queryString("cash-flow", { from: p.from, to: p.to })}
    >
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full min-w-[560px] text-sm">
          <tbody>
            <tr className="bg-slate-50 font-medium">
              <td className={td}>Cash, bank and wallets on {formatDate(p.from)} (opening)</td>
              <td className={num}>{money(cf.openingCash)}</td>
            </tr>
            {cf.sections.map((section) => (
              <SectionRows key={section.section} label={SECTION_LABELS[section.section]} section={section} />
            ))}
            <tr className="border-t-2 border-slate-300 font-medium">
              <td className={td}>Net change in cash</td>
              <td className={num}>{money(cf.netChange)}</td>
            </tr>
            <tr className="bg-slate-50 font-semibold">
              <td className={td}>Cash, bank and wallets on {formatDate(p.to)} (closing)</td>
              <td className={num}>{money(cf.closingCash)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {!cf.reconciles && <p className="font-medium text-red-700">Opening cash plus the net change does not equal closing cash. Tell your Admin.</p>}
      <p className="text-xs text-slate-500">Money in is positive; money out is in brackets.</p>
    </ReportShell>
  );
}

function SectionRows({ label, section }: { label: string; section: Awaited<ReturnType<typeof cashFlow>>["sections"][number] }) {
  return (
    <>
      <tr className="border-t border-slate-200">
        <td className={`${td} font-medium text-slate-700`} colSpan={2}>
          {label}
        </td>
      </tr>
      {section.lines.length === 0 && (
        <tr>
          <td className={`${td} pl-6 text-slate-500`} colSpan={2}>
            None
          </td>
        </tr>
      )}
      {section.lines.map((line) => (
        <tr key={line.key}>
          <td className={`${td} pl-6`}>
            {line.label}
            <span className="block text-xs text-slate-500">{line.accounts.map((a) => `${a.code} ${a.name}`).join(" · ")}</span>
          </td>
          <td className={num}>{money(line.amount)}</td>
        </tr>
      ))}
      <tr>
        <td className={`${td} pl-6 font-medium`}>Net cash from {label.toLowerCase()}</td>
        <td className={`${num} font-medium`}>{money(section.total)}</td>
      </tr>
    </>
  );
}
