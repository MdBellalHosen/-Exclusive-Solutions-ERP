import Link from "next/link";
import type { StatementGroup } from "@/modules/reports/statements";
import { money, num, td, th } from "./report-shell";

type Total = { label: string; amount: string; previous: string | null; strong?: boolean };

/** Accounts grouped under their top-level group, with group totals and an optional earlier column. */
export function StatementTable({
  title,
  groups,
  total,
  extraRows = [],
  compare,
  columns,
  ledgerLink,
}: {
  title: string;
  groups: StatementGroup[];
  total: Total;
  extraRows?: Total[];
  compare: boolean;
  columns: [string, string?];
  ledgerLink?: (accountId: string) => string;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="w-full min-w-[560px] text-sm">
        <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className={th}>{title}</th>
            <th className={`${th} text-right`}>{columns[0]}</th>
            {compare && <th className={`${th} text-right`}>{columns[1]}</th>}
          </tr>
        </thead>
        <tbody>
          {groups.length === 0 && extraRows.length === 0 && (
            <tr>
              <td className={`${td} text-slate-500`} colSpan={compare ? 3 : 2}>
                Nothing posted.
              </td>
            </tr>
          )}
          {groups.map((group) => (
            <GroupRows key={group.code} group={group} compare={compare} ledgerLink={ledgerLink} />
          ))}
          {extraRows.map((row) => (
            <tr key={row.label} className="border-t border-slate-100">
              <td className={`${td} pl-6`}>{row.label}</td>
              <td className={num}>{money(row.amount)}</td>
              {compare && <td className={num}>{money(row.previous)}</td>}
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
          <tr>
            <td className={td}>{total.label}</td>
            <td className={num}>{money(total.amount)}</td>
            {compare && <td className={num}>{money(total.previous)}</td>}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function GroupRows({ group, compare, ledgerLink }: { group: StatementGroup; compare: boolean; ledgerLink?: (accountId: string) => string }) {
  return (
    <>
      <tr className="border-t border-slate-200">
        <td className={`${td} font-medium text-slate-700`} colSpan={compare ? 3 : 2}>
          {group.name}
        </td>
      </tr>
      {group.lines.map((line) => (
        <tr key={line.accountId} className="hover:bg-slate-50">
          <td className={`${td} pl-6`}>
            <span className="tabular-nums text-slate-500">{line.code}</span>{" "}
            {ledgerLink ? (
              <Link href={ledgerLink(line.accountId)} className="hover:underline">
                {line.name}
              </Link>
            ) : (
              line.name
            )}
          </td>
          <td className={num}>{money(line.amount)}</td>
          {compare && <td className={num}>{money(line.previous)}</td>}
        </tr>
      ))}
      <tr className="text-slate-700">
        <td className={`${td} pl-6 font-medium`}>Total {group.name.toLowerCase()}</td>
        <td className={`${num} font-medium`}>{money(group.total)}</td>
        {compare && <td className={`${num} font-medium`}>{money(group.previous)}</td>}
      </tr>
    </>
  );
}

/** A single highlighted figure row between statement tables, e.g. gross profit. */
export function ResultRow({ label, amount, previous, compare }: Total & { compare: boolean }) {
  const negative = amount.startsWith("-");
  return (
    <div className={`flex flex-wrap items-baseline justify-between gap-4 rounded-lg border px-4 py-3 ${negative ? "border-red-200 bg-red-50" : "border-green-200 bg-green-50"}`}>
      <span className="font-semibold">{label}</span>
      <span className="flex gap-8 tabular-nums">
        <span className={`text-lg font-semibold ${negative ? "text-red-700" : ""}`}>{money(amount)}</span>
        {compare && <span className="text-slate-600">{money(previous)}</span>}
      </span>
    </div>
  );
}
