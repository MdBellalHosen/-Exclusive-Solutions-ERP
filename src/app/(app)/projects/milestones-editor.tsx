"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { MILESTONE_TRIGGER_LABELS } from "@/lib/labels";
import { formatTaka } from "@/lib/money";
import { invoiceMilestoneAction, saveMilestonesAction } from "./actions";

export type MilestoneRow = {
  id?: string;
  name: string;
  trigger: string;
  percent: string;
  dueDate: string;
  amount?: string;
  invoice?: { id: string; number: string; status: string } | null;
};

const cell = "rounded-md border border-slate-300 px-2 py-1.5 text-sm disabled:bg-slate-50";

/** The usual split for a solar EPC contract; the team can change it per project. */
const TYPICAL: MilestoneRow[] = [
  { name: "Advance", trigger: "ADVANCE", percent: "30", dueDate: "" },
  { name: "On delivery of equipment", trigger: "DELIVERY", percent: "50", dueDate: "" },
  { name: "On commissioning", trigger: "COMMISSIONING", percent: "20", dueDate: "" },
];

function percentTotal(rows: MilestoneRow[]): number {
  return Math.round(rows.reduce((sum, row) => sum + (Number(row.percent) || 0), 0) * 100) / 100;
}

export function MilestonesEditor({
  projectId,
  initial,
  canEdit,
  canBill,
}: {
  projectId: string;
  initial: MilestoneRow[];
  canEdit: boolean;
  /** False until the project has a customer and a contract value. */
  canBill: boolean;
}) {
  const [rows, setRows] = useState<MilestoneRow[]>(initial);
  const [state, formAction, pending] = useActionState(saveMilestonesAction, undefined);
  const [billState, billAction, billing] = useActionState(invoiceMilestoneAction, undefined);
  const total = percentTotal(rows);
  const dirty = JSON.stringify(rows) !== JSON.stringify(initial);

  const update = (i: number, patch: Partial<MilestoneRow>) =>
    setRows(rows.map((row, j) => (j === i ? { ...row, ...patch } : row)));

  return (
    <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-semibold">Milestones</h2>
        <p className={`text-sm tabular-nums ${total > 100 ? "text-red-700" : total === 100 ? "text-green-700" : "text-slate-600"}`}>
          {total}% of the contract planned{total !== 100 && rows.length > 0 ? " (usually 100%)" : ""}
        </p>
      </div>
      <p className="text-sm text-slate-600">
        Each milestone raises its own invoice. Retention is held back on each invoice at the project&apos;s retention
        percent; use a &ldquo;Retention&rdquo; milestone only when the contract bills the last part separately.
      </p>

      {rows.length === 0 ? (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-dashed border-slate-300 px-4 py-6 text-sm text-slate-600">
          No milestones yet.
          {canEdit && (
            <button type="button" onClick={() => setRows(TYPICAL)} className="underline">
              Start with 30% advance, 50% on delivery, 20% on commissioning
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="py-2 pr-2">Milestone</th>
                <th className="px-2 py-2">Billed</th>
                <th className="px-2 py-2 text-right">%</th>
                <th className="px-2 py-2">Due</th>
                <th className="px-2 py-2 text-right">Amount ৳</th>
                <th className="py-2 pl-2">Invoice</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row, i) => {
                const billed = Boolean(row.invoice);
                return (
                  <tr key={row.id ?? `new-${i}`}>
                    <td className="py-2 pr-2">
                      <input
                        aria-label={`Milestone ${i + 1} name`}
                        value={row.name}
                        disabled={!canEdit}
                        onChange={(e) => update(i, { name: e.target.value })}
                        className={`${cell} w-full`}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <select
                        aria-label={`Milestone ${i + 1} billed`}
                        value={row.trigger}
                        disabled={!canEdit}
                        onChange={(e) => update(i, { trigger: e.target.value })}
                        className={cell}
                      >
                        {Object.entries(MILESTONE_TRIGGER_LABELS).map(([value, text]) => (
                          <option key={value} value={value}>
                            {text}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2 text-right">
                      <input
                        aria-label={`Milestone ${i + 1} percent`}
                        value={row.percent}
                        inputMode="decimal"
                        disabled={!canEdit || billed}
                        title={billed ? "Already billed" : undefined}
                        onChange={(e) => update(i, { percent: e.target.value })}
                        className={`${cell} w-20 text-right tabular-nums`}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        aria-label={`Milestone ${i + 1} due date`}
                        type="date"
                        value={row.dueDate}
                        disabled={!canEdit}
                        onChange={(e) => update(i, { dueDate: e.target.value })}
                        className={cell}
                      />
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {row.amount !== undefined ? formatTaka(row.amount, { symbol: false }) : "—"}
                    </td>
                    <td className="py-2 pl-2">
                      {row.invoice ? (
                        <Link href={`/invoices/${row.invoice.id}`} className="text-brand-700 hover:underline">
                          {row.invoice.number}
                          {row.invoice.status === "DRAFT" && <span className="ml-1 text-xs text-slate-500">(draft)</span>}
                        </Link>
                      ) : row.id && !dirty && canEdit ? (
                        <form action={billAction}>
                          <input type="hidden" name="milestoneId" value={row.id} />
                          <input type="hidden" name="projectId" value={projectId} />
                          <button
                            type="submit"
                            disabled={billing || !canBill}
                            title={canBill ? undefined : "Choose the customer and contract value first"}
                            className="rounded-md border border-slate-300 bg-white px-3 py-1 text-xs font-medium hover:bg-slate-50 disabled:opacity-50"
                          >
                            Raise invoice
                          </button>
                        </form>
                      ) : canEdit ? (
                        <span className="text-xs text-slate-500">Save first</span>
                      ) : null}
                      {canEdit && !billed && (
                        <button
                          type="button"
                          onClick={() => setRows(rows.filter((_, j) => j !== i))}
                          className="ml-2 text-xs text-slate-500 underline"
                          aria-label={`Remove milestone ${i + 1}`}
                        >
                          Remove
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {canEdit && (
        <form action={formAction} className="flex flex-wrap items-center gap-3">
          <input type="hidden" name="projectId" value={projectId} />
          <input
            type="hidden"
            name="milestones"
            value={JSON.stringify(rows.map(({ id, name, trigger, percent, dueDate }) => ({ id, name, trigger, percent, dueDate })))}
          />
          <button
            type="button"
            onClick={() => setRows([...rows, { name: "", trigger: "OTHER", percent: "", dueDate: "" }])}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            Add milestone
          </button>
          <button
            type="submit"
            disabled={pending || !dirty}
            className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {pending ? "Saving…" : "Save milestones"}
          </button>
          {state?.error && (
            <p role="alert" className="text-sm text-red-700">
              {state.error}
            </p>
          )}
          {state?.message && !dirty && <p className="text-sm text-green-700">{state.message}</p>}
        </form>
      )}
      {billState?.error && (
        <p role="alert" className="text-sm text-red-700">
          {billState.error}
        </p>
      )}
    </section>
  );
}
