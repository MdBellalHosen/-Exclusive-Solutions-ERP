"use client";

import { useActionState } from "react";
import { COST_HEAD_LABELS, COST_HEADS } from "@/lib/project-costing";
import { saveBudgetAction } from "../actions";

export function BudgetForm({ projectId, values }: { projectId: string; values: Record<string, string> }) {
  const [state, action, pending] = useActionState(saveBudgetAction, undefined);
  return (
    <form action={action} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <input type="hidden" name="projectId" value={projectId} />
      <div>
        <h3 className="text-sm font-semibold">Set the budget</h3>
        <p className="text-xs text-slate-500">Before VAT, by cost head. Leave a head empty if it has no budget.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {COST_HEADS.map((head) => (
          <label key={head} className="text-sm font-medium text-slate-700">
            {COST_HEAD_LABELS[head]}
            <input
              name={`budget.${head}`}
              defaultValue={values[head] ?? ""}
              inputMode="decimal"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-2 py-1.5 text-right text-sm tabular-nums"
            />
          </label>
        ))}
      </div>
      {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state?.message && <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{state.message}</p>}
      <button type="submit" disabled={pending} className="rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60">
        Save budget
      </button>
    </form>
  );
}
