"use client";

import { useActionState } from "react";
import { addMoneyAccountAction } from "./actions";

const field = "mt-1 block w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm";

export function AddMoneyAccountForm() {
  const [state, formAction, pending] = useActionState(addMoneyAccountAction, undefined);
  return (
    <form action={formAction} className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
      <label className="text-sm font-medium text-slate-700">
        Kind
        <select name="kind" defaultValue="BANK" className={field}>
          <option value="BANK">Bank account</option>
          <option value="WALLET">Mobile wallet (bKash, Nagad, Rocket)</option>
          <option value="CASH">Cash box</option>
        </select>
      </label>
      <label className="min-w-64 flex-1 text-sm font-medium text-slate-700">
        Name
        <input name="name" required placeholder="e.g. City Bank 1503-xxxx (Gulshan)" className={field} />
      </label>
      <button type="submit" disabled={pending} className="rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60">
        Add account
      </button>
      {state?.error && <p className="w-full text-sm text-red-700">{state.error}</p>}
      {state?.message && <p className="w-full text-sm text-green-700">{state.message}</p>}
    </form>
  );
}
