import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { ACCOUNT_TYPE_LABELS } from "@/lib/labels";
import { trialBalanceReport } from "@/modules/reports/statements";
import { requireReportReader } from "../guard";
import { queryString, readParams, type ReportSearch } from "../params";
import { Empty, money, num, ReportShell, td, th } from "../report-shell";

export const metadata: Metadata = { title: "Trial balance" };

export default async function TrialBalancePage({ searchParams }: { searchParams: Promise<ReportSearch> }) {
  await requireReportReader();
  const p = readParams(await searchParams);
  const filters = { projectId: p.projectId, partyId: p.partyId };
  const tb = await trialBalanceReport(prisma, DEFAULT_COMPANY_ID, p, filters);
  const filtered = Boolean(p.projectId || p.partyId);
  const ledger = (accountId: string) =>
    `/reports/general-ledger?${new URLSearchParams({ account: accountId, from: p.from, to: p.to, ...(p.projectId ? { project: p.projectId } : {}), ...(p.partyId ? { party: p.partyId } : {}) })}`;

  return (
    <ReportShell
      title="Trial balance"
      description={`Do the books balance, and what is each account's balance? Opening balance on ${formatDate(p.from)}, what moved up to ${formatDate(p.to)}, and the closing balance. Debit balances are positive, credit balances in brackets.`}
      fields={["range", "project", "party"]}
      values={{ from: p.from, to: p.to, project: p.projectId, party: p.partyId }}
      exportQuery={queryString("trial-balance", { from: p.from, to: p.to, project: p.projectId, party: p.partyId })}
    >
      {tb.rows.length === 0 ? (
        <Empty text="Nothing posted yet." />
      ) : (
        <div className="space-y-2">
          {!filtered && (
            <p className={`text-sm ${tb.balanced ? "text-green-700" : "font-medium text-red-700"}`}>
              {tb.balanced ? "The books balance: closing debits equal closing credits." : "The closing debits and credits do not agree. Tell your Admin."}
            </p>
          )}
          {filtered && <p className="text-sm text-slate-600">Filtered to one project or party, so the columns need not balance.</p>}
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className={th}>Account</th>
                  <th className={th}>Type</th>
                  <th className={`${th} text-right`}>Opening ৳</th>
                  <th className={`${th} text-right`}>Debit ৳</th>
                  <th className={`${th} text-right`}>Credit ৳</th>
                  <th className={`${th} text-right`}>Closing ৳</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tb.rows.map((row) => (
                  <tr key={row.accountId} className="hover:bg-slate-50">
                    <td className={td}>
                      <span className="tabular-nums text-slate-500">{row.code}</span>{" "}
                      <Link href={ledger(row.accountId)} className="hover:underline">
                        {row.name}
                      </Link>
                    </td>
                    <td className={`${td} text-slate-600`}>{ACCOUNT_TYPE_LABELS[row.type]}</td>
                    <td className={num}>{money(row.opening)}</td>
                    <td className={num}>{money(row.debit)}</td>
                    <td className={num}>{money(row.credit)}</td>
                    <td className={num}>{money(row.closing)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
                <tr>
                  <td className={td} colSpan={3}>
                    Total · closing debits {money(tb.totals.closingDebit)}, credits {money(tb.totals.closingCredit)}
                  </td>
                  <td className={num}>{money(tb.totals.debit)}</td>
                  <td className={num}>{money(tb.totals.credit)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
    </ReportShell>
  );
}
