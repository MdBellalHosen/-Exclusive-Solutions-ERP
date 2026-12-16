"use client";

import { useActionState } from "react";
import { repeatInvoiceAction } from "../recurring-actions";

const field = "mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";

const INTERVALS = [
  { months: 1, label: "Every month" },
  { months: 3, label: "Every 3 months" },
  { months: 6, label: "Every 6 months" },
  { months: 12, label: "Every year" },
];

export function RepeatInvoiceForm({ invoiceId, name, day, start }: { invoiceId: string; name: string; day: number; start: string }) {
  const [state, action, pending] = useActionState(repeatInvoiceAction, undefined);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="invoiceId" value={invoiceId} />
      <div className="grid gap-3 sm:grid-cols-5">
        <label className="text-sm font-medium text-slate-700 sm:col-span-2">
          Contract name
          <input name="name" required maxLength={80} defaultValue={name} className={field} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          How often
          <select name="everyMonths" defaultValue="1" className={field}>
            {INTERVALS.map((i) => (
              <option key={i.months} value={i.months}>
                {i.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">
          Day of the month
          <input name="dayOfMonth" type="number" min={1} max={31} required defaultValue={day} className={field} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Starting
          <input name="startDate" type="date" required defaultValue={start} className={field} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Until <span className="font-normal text-slate-500">(contract end, optional)</span>
          <input name="endDate" type="date" className={field} />
        </label>
      </div>
      {state?.error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state?.message && <p className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">{state.message}</p>}
      <button type="submit" disabled={pending} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-60">
        Bill on this schedule
      </button>
    </form>
  );
}
