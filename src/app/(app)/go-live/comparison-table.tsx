import { formatTaka, toPaisa } from "@/lib/money";
import type { CheckResult } from "@/modules/setup/go-live";

const STATUS = {
  MATCH: { label: "Agrees", style: "text-green-700" },
  DIFFERENT: { label: "Different", style: "font-medium text-red-700" },
  ONLY_OLD: { label: "Only in the old books", style: "text-amber-800" },
  ONLY_OURS: { label: "Only here", style: "text-amber-800" },
} as const;

const money = (value: string | null) => (value === null ? "—" : toPaisa(value) === 0n ? "0.00" : formatTaka(value, { symbol: false, negative: "brackets" }));

/** The old books against this system, row by row; differences first. */
export function ComparisonTable({ result, kind }: { result: CheckResult; kind: string }) {
  const what = kind === "TRIAL_BALANCE" ? "Account (debit positive)" : kind === "CUSTOMERS" ? "Customer (what they owe)" : "Supplier (what we owe)";
  return (
    <div className="space-y-2">
      {result.problems.length > 0 && (
        <div className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">
          <p className="font-medium">Rows that could not be read</p>
          <ul className="mt-1 list-disc pl-5">
            {result.problems.map((p) => (
              <li key={p.line}>
                Row {p.line}: {p.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">{what}</th>
              <th className="px-3 py-2 text-right">Old books ৳</th>
              <th className="px-3 py-2 text-right">This system ৳</th>
              <th className="px-3 py-2 text-right">Difference ৳</th>
              <th className="px-3 py-2">Result</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {result.rows.map((row) => (
              <tr key={row.key}>
                <td className="px-3 py-2">{row.label}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(row.old)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{money(row.ours)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{toPaisa(row.difference) === 0n ? "—" : money(row.difference)}</td>
                <td className={`px-3 py-2 ${STATUS[row.status].style}`}>{STATUS[row.status].label}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-slate-300 bg-slate-50 font-semibold">
            <tr>
              <td className="px-3 py-2">Net total</td>
              <td className="px-3 py-2 text-right tabular-nums">{money(result.oldTotal)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{money(result.oursTotal)}</td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
