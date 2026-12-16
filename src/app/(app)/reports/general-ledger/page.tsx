import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { VOUCHER_TYPE_LABELS } from "@/lib/labels";
import { isLedgerError } from "@/modules/ledger/errors";
import { generalLedger } from "@/modules/reports/statements";
import { requireReportReader } from "../guard";
import { queryString, readParams, type ReportSearch } from "../params";
import { Empty, money, num, ReportShell, td, th } from "../report-shell";

export const metadata: Metadata = { title: "General ledger" };

export default async function GeneralLedgerPage({ searchParams }: { searchParams: Promise<ReportSearch> }) {
  await requireReportReader();
  const p = readParams(await searchParams);
  const filters = { projectId: p.projectId, partyId: p.partyId };
  let ledger: Awaited<ReturnType<typeof generalLedger>> | null = null;
  let problem: string | null = null;
  if (p.accountId) {
    try {
      ledger = await generalLedger(prisma, DEFAULT_COMPANY_ID, p.accountId, p, filters);
    } catch (error) {
      if (!isLedgerError(error)) throw error;
      problem = error.message;
    }
  }

  return (
    <ReportShell
      title={ledger ? `${ledger.account.code} ${ledger.account.name}` : "General ledger"}
      description="Every entry behind an account's balance, with a running balance. Debit balances are positive, credit balances in brackets."
      fields={["account", "range", "project", "party"]}
      values={{ account: p.accountId, from: p.from, to: p.to, project: p.projectId, party: p.partyId }}
      exportQuery={ledger ? queryString("general-ledger", { account: p.accountId, from: p.from, to: p.to, project: p.projectId, party: p.partyId }) : undefined}
    >
      {problem && <p className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">{problem}</p>}
      {!ledger && !problem && <Empty text="Choose an account to see its entries." />}
      {ledger && (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[960px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className={th}>Date</th>
                <th className={th}>Voucher</th>
                <th className={th}>Details</th>
                <th className={`${th} text-right`}>Debit ৳</th>
                <th className={`${th} text-right`}>Credit ৳</th>
                <th className={`${th} text-right`}>Balance ৳</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr className="text-slate-600">
                <td className={`${td} tabular-nums`}>{formatDate(p.from)}</td>
                <td className={td} colSpan={4}>
                  Opening balance
                </td>
                <td className={num}>{money(ledger.opening)}</td>
              </tr>
              {ledger.lines.map((line) => (
                <tr key={line.id}>
                  <td className={`${td} tabular-nums`}>{formatDate(fromDbDate(line.date))}</td>
                  <td className={td}>
                    <Link href={`/vouchers/${line.voucherId}`} className="text-brand-700 hover:underline">
                      {line.number}
                    </Link>
                    <span className="block text-xs text-slate-500">{VOUCHER_TYPE_LABELS[line.type]}</span>
                  </td>
                  <td className={`${td} text-slate-600`}>
                    {line.narration}
                    {(line.party || line.project) && (
                      <span className="block text-xs text-slate-500">{[line.party, line.project].filter(Boolean).join(" · ")}</span>
                    )}
                  </td>
                  <td className={num}>{money(line.debit)}</td>
                  <td className={num}>{money(line.credit)}</td>
                  <td className={num}>{money(line.balance)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
              <tr>
                <td className={td} colSpan={3}>
                  Closing balance on {formatDate(p.to)}
                </td>
                <td className={num}>{money(ledger.totals.debit)}</td>
                <td className={num}>{money(ledger.totals.credit)}</td>
                <td className={num}>{money(ledger.closing)}</td>
              </tr>
            </tfoot>
          </table>
          {ledger.truncated && <p className="px-3 py-2 text-xs text-amber-700">Showing the first 2,000 entries. Choose a shorter period to see the rest.</p>}
        </div>
      )}
    </ReportShell>
  );
}
