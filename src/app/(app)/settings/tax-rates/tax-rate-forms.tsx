"use client";

import { useActionState } from "react";
import { addTaxRateAction, endTaxRateAction } from "./actions";

const input = "mt-1 block w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm";
const label = "text-sm font-medium text-slate-700";

export function AddTaxRateForm({ today }: { today: string }) {
  const [state, formAction, pending] = useActionState(addTaxRateAction, undefined);
  return (
    <form action={formAction} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="text-base font-semibold">Add a rate, or a new rate for an existing code</h2>
      <p className="text-sm text-slate-600">
        A new rate for an existing code ends the old one the day before, so documents dated earlier keep the old rate.
      </p>
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <label className={label}>
          Kind
          <select name="kind" defaultValue="VDS" className={input}>
            <option value="VAT">VAT</option>
            <option value="VDS">VDS (VAT deducted from suppliers)</option>
            <option value="TDS">TDS (income tax deducted from suppliers)</option>
            <option value="AIT">AIT</option>
          </select>
        </label>
        <label className={label}>
          Code
          <input name="code" required placeholder="VDS-S004" className={`${input} uppercase`} />
        </label>
        <label className={`${label} sm:col-span-2`}>
          Name
          <input name="name" required placeholder="Construction firm (S004.00)" className={input} />
        </label>
        <label className={label}>
          Rate %
          <input name="rate" required inputMode="decimal" placeholder="10" className={`${input} text-right`} />
        </label>
        <label className={label}>
          From
          <input name="effectiveFrom" type="date" required defaultValue={today} className={input} />
        </label>
        <label className={`${label} sm:col-span-3 lg:col-span-6`}>
          Source <span className="font-normal text-slate-500">(SRO or notification, optional)</span>
          <input name="description" placeholder="e.g. VDS Rules 2025, SRO No-…" className={input} />
        </label>
      </div>
      {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state?.message && <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{state.message}</p>}
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
      >
        Add rate
      </button>
    </form>
  );
}

export function EndTaxRateForm({ id, today }: { id: string; today: string }) {
  const [state, formAction, pending] = useActionState(endTaxRateAction, undefined);
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="date" name="lastDay" defaultValue={today} aria-label="Last day" className="rounded-lg border border-slate-300 px-2 py-1 text-xs" />
      <button type="submit" disabled={pending} className="text-xs text-red-700 underline">
        End
      </button>
      {state?.error && <span className="text-xs text-red-700">{state.error}</span>}
    </form>
  );
}
