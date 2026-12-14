"use client";

import { useActionState } from "react";
import { applyAdvanceAction } from "../../receipts/actions";

export function ApplyAdvanceForm({
  customerId,
  invoices,
  today,
}: {
  customerId: string;
  invoices: { id: string; number: string; outstanding: string }[];
  today: string;
}) {
  const [state, formAction, pending] = useActionState(applyAdvanceAction, undefined);
  return (
    <form action={formAction} className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
      <input type="hidden" name="customerId" value={customerId} />
      <h2 className="text-base font-semibold">Use the advance to settle invoices</h2>
      <label className="block max-w-xs text-sm font-medium text-slate-700">
        Date
        <input type="date" name="date" required defaultValue={today} className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
      </label>
      <ul className="space-y-2">
        {invoices.map((invoice) => (
          <li key={invoice.id} className="flex flex-wrap items-center gap-3 text-sm">
            <input type="hidden" name="invoiceId" value={invoice.id} />
            <span className="w-40 font-medium">{invoice.number}</span>
            <span className="w-40 text-slate-500">open ৳{invoice.outstanding}</span>
            <input
              name="amount"
              inputMode="decimal"
              aria-label={`Advance to use on ${invoice.number}`}
              placeholder="0"
              className="w-36 rounded-md border border-slate-300 px-2 py-1 text-right text-sm"
            />
          </li>
        ))}
      </ul>
      {state?.error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state?.message && <p className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">{state.message}</p>}
      <button
        type="submit"
        disabled={pending}
        className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
      >
        Apply advance
      </button>
    </form>
  );
}
