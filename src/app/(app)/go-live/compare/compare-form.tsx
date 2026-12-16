"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { compareAction } from "../actions";
import { ComparisonTable } from "../comparison-table";

const field = "mt-1 block w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm";
const HELP = {
  TRIAL_BALANCE:
    "Columns: Code and/or Account, then Debit and Credit (or one Balance column, with Dr/Cr or minus for credit). Put this system's account code next to each line of the old trial balance; lines are matched by code, then by name. Receivables, payables and advances are compared as totals.",
  CUSTOMERS: "Columns: Name and Balance (what the customer owes; minus for an advance they paid). Names are matched as written, ignoring case.",
  SUPPLIERS: "Columns: Name and Balance (what we owe the supplier; minus for an advance we paid). Names are matched as written, ignoring case.",
} as const;

export function CompareForm({ defaultKind, goLiveDate, today }: { defaultKind: keyof typeof HELP; goLiveDate: string | null; today: string }) {
  const [state, action, pending] = useActionState(compareAction, undefined);
  const [kind, setKind] = useState<keyof typeof HELP>(defaultKind);
  const [opening, setOpening] = useState(goLiveDate !== null);
  return (
    <div className="space-y-4">
      <form action={action} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm font-medium text-slate-700">
            Compare
            <select name="kind" value={kind} onChange={(e) => setKind(e.target.value as keyof typeof HELP)} className={field}>
              <option value="TRIAL_BALANCE">The old trial balance</option>
              <option value="CUSTOMERS">What each customer owes</option>
              <option value="SUPPLIERS">What we owe each supplier</option>
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">
            CSV from the old system
            <input name="file" type="file" required accept=".csv,text/csv" className="mt-1 block w-full text-sm" />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Figures as on
            <input key={opening ? "o" : "d"} name="asOf" type="date" required defaultValue={opening && goLiveDate ? goLiveDate : today} className={field} />
          </label>
        </div>
        {goLiveDate && (
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" name="openingOnly" value="1" checked={opening} onChange={(e) => setOpening(e.target.checked)} />
            Against the opening balances only (for the go-live check; use the old books&apos; closing figures from the day before {goLiveDate})
          </label>
        )}
        <p className="text-xs text-slate-500">{HELP[kind]}</p>
        <button type="submit" disabled={pending} className="rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60">
          {pending ? "Comparing…" : "Compare"}
        </button>
      </form>
      {state?.error && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{state.error}</p>}
      {state?.result && (
        <section className="space-y-2">
          <p className={`text-sm ${state.differences === 0 ? "text-green-700" : "font-medium text-red-700"}`}>
            {state.differences === 0 ? `Everything agrees: ${state.matched} rows.` : `${state.differences} differences, ${state.matched} rows agree.`}{" "}
            <Link href="/go-live" className="font-normal text-slate-700 underline">
              Back to the checklist
            </Link>
          </p>
          <ComparisonTable result={state.result} kind={kind} />
        </section>
      )}
    </div>
  );
}
