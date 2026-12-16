import type { Metadata } from "next";
import Link from "next/link";
import type { VoucherType } from "@prisma/client";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { VOUCHER_TYPE_LABELS } from "@/lib/labels";
import { dayBook } from "@/modules/reports/statements";
import { requireReportReader } from "../guard";
import { queryString, readParams, type ReportSearch } from "../params";
import { Empty, money, num, ReportShell, td, th } from "../report-shell";

export const metadata: Metadata = { title: "Day book" };

const TYPES = ["PAYMENT", "RECEIPT", "JOURNAL", "CONTRA", "SALES", "PURCHASE", "CREDIT_NOTE", "DEBIT_NOTE"];

export default async function DayBookPage({ searchParams }: { searchParams: Promise<ReportSearch> }) {
  await requireReportReader();
  const search = await searchParams;
  const p = readParams({ ...search, from: search.from ?? search.to, to: search.to ?? search.from });
  const type = p.type && TYPES.includes(p.type) ? (p.type as VoucherType) : null;
  // The day book opens on today.
  const period = search.from || search.to ? { from: p.from, to: p.to } : { from: p.today, to: p.today };
  const book = await dayBook(prisma, DEFAULT_COMPANY_ID, period, type);

  return (
    <ReportShell
      title="Day book"
      description="What moved, voucher by voucher, with every line."
      fields={["range", "type"]}
      values={{ from: period.from, to: period.to, type }}
      exportQuery={queryString("day-book", { from: period.from, to: period.to, type })}
    >
      {book.rows.length === 0 ? (
        <Empty text={`Nothing posted ${period.from === period.to ? `on ${formatDate(period.from)}` : "in this period"}.`} />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className={th}>Date</th>
                <th className={th}>Voucher</th>
                <th className={th}>Account</th>
                <th className={`${th} text-right`}>Debit ৳</th>
                <th className={`${th} text-right`}>Credit ৳</th>
              </tr>
            </thead>
            {book.rows.map((v) => (
              <tbody key={v.id} className="border-t border-slate-200">
                {v.lines.map((line, i) => (
                  <tr key={i}>
                    {i === 0 ? (
                      <>
                        <td className={`${td} align-top tabular-nums`} rowSpan={v.lines.length}>
                          {formatDate(fromDbDate(v.date))}
                        </td>
                        <td className={`${td} align-top`} rowSpan={v.lines.length}>
                          <Link href={`/vouchers/${v.id}`} className="text-brand-700 hover:underline">
                            {v.number}
                          </Link>
                          <span className="block text-xs text-slate-500">{VOUCHER_TYPE_LABELS[v.type]}</span>
                          <span className="block max-w-xs text-xs text-slate-600">{v.narration}</span>
                        </td>
                      </>
                    ) : null}
                    <td className={td}>
                      {line.account}
                      {line.party && <span className="block text-xs text-slate-500">{line.party}</span>}
                    </td>
                    <td className={num}>{money(line.debit)}</td>
                    <td className={num}>{money(line.credit)}</td>
                  </tr>
                ))}
              </tbody>
            ))}
            <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
              <tr>
                <td className={td} colSpan={3}>
                  {book.rows.length} vouchers
                </td>
                <td className={num}>{money(book.total)}</td>
                <td className={num}>{money(book.total)}</td>
              </tr>
            </tfoot>
          </table>
          {book.truncated && <p className="px-3 py-2 text-xs text-amber-700">Showing the first 500 vouchers. Choose a shorter period to see the rest.</p>}
        </div>
      )}
    </ReportShell>
  );
}
