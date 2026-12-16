import { formatTaka, toPaisa } from "@/lib/money";
import { COST_HEAD_LABELS } from "@/lib/project-costing";
import type { projectPnl } from "@/modules/projects/costing";

type Pnl = Awaited<ReturnType<typeof projectPnl>>;

const pct = (value: string | null) => (value === null ? "—" : `${value}%`);
const negative = (value: string) => value.startsWith("-");

/** Project profit, budget against actual and cash position (PRD PRJ-3, PRJ-4). */
export function ProjectPnl({ pnl }: { pnl: Pnl }) {
  const cards = [
    { label: "Revenue billed", value: formatTaka(pnl.revenue), note: "Posted invoices less credit notes, before VAT" },
    { label: "Cost to date", value: formatTaka(pnl.cost), note: "Posted bills, expenses and payments for the project" },
    {
      label: "Gross margin",
      value: formatTaka(pnl.margin),
      note: `${pct(pnl.marginPercent)} of revenue${pnl.budgetedMarginPercent ? ` · budget allows ${pnl.budgetedMarginPercent}%` : ""}`,
      bad: negative(pnl.margin),
    },
    {
      label: "Cash in less cash out",
      value: formatTaka(pnl.netCash),
      note: `${formatTaka(pnl.received)} received, ${formatTaka(pnl.paid)} paid`,
      bad: negative(pnl.netCash),
    },
  ];
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Profit and budget</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((card) => (
          <div key={card.label} className="rounded-lg border border-slate-200 bg-white p-4">
            <p className="text-sm text-slate-500">{card.label}</p>
            <p className={`mt-1 text-xl font-semibold tabular-nums ${card.bad ? "text-red-700" : ""}`}>{card.value}</p>
            <p className="mt-1 text-xs text-slate-500">{card.note}</p>
          </div>
        ))}
      </div>
      {toPaisa(pnl.overdue) > 0n && (
        <p className="rounded-md bg-amber-50 px-4 py-2 text-sm text-amber-900">
          {formatTaka(pnl.overdue)} of the {formatTaka(pnl.owed)} the customer owes is past its due date.
        </p>
      )}

      {pnl.budget.lines.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-6 text-center text-sm text-slate-500">
          No budget or costs yet.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2">Cost head</th>
                <th className="px-4 py-2 text-right">Budget ৳</th>
                <th className="px-4 py-2 text-right">Actual ৳</th>
                <th className="px-4 py-2 text-right">Left ৳</th>
                <th className="px-4 py-2 text-right">Used</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pnl.budget.lines.map((line) => (
                <tr key={line.head} className={line.over ? "bg-red-50/60" : ""}>
                  <td className="px-4 py-2">{COST_HEAD_LABELS[line.head]}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatTaka(line.budget, { symbol: false })}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatTaka(line.actual, { symbol: false })}</td>
                  <td className={`px-4 py-2 text-right tabular-nums ${line.over ? "font-medium text-red-700" : ""}`}>
                    {formatTaka(line.remaining, { symbol: false })}
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{line.over && line.usedPercent === null ? "No budget" : pct(line.usedPercent)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-slate-200 bg-slate-50 font-medium">
              <tr>
                <td className="px-4 py-2">Total</td>
                <td className="px-4 py-2 text-right tabular-nums">{formatTaka(pnl.budget.budget, { symbol: false })}</td>
                <td className="px-4 py-2 text-right tabular-nums">{formatTaka(pnl.budget.actual, { symbol: false })}</td>
                <td className={`px-4 py-2 text-right tabular-nums ${negative(pnl.budget.remaining) ? "text-red-700" : ""}`}>
                  {formatTaka(pnl.budget.remaining, { symbol: false })}
                </td>
                <td className="px-4 py-2 text-right tabular-nums">{pct(pnl.budget.usedPercent)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
