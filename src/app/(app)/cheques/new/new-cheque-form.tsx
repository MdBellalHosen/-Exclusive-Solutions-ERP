"use client";

import { useActionState } from "react";
import { recordChequeAction } from "../actions";

const field = "mt-1 block w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm";
const label = "text-sm font-medium text-slate-700";

export function NewChequeForm({
  today,
  parties,
  banks,
}: {
  today: string;
  parties: { id: string; label: string }[];
  banks: { id: string; label: string }[];
}) {
  const [state, formAction, pending] = useActionState(recordChequeAction, undefined);
  return (
    <form action={formAction} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label className={label}>
          Cheque
          <select name="direction" defaultValue="RECEIVED" className={field}>
            <option value="RECEIVED">Received from a customer or other party</option>
            <option value="ISSUED">Issued by us</option>
          </select>
        </label>
        <label className={label}>
          Cheque no.
          <input name="chequeNo" required className={field} />
        </label>
        <label className={label}>
          Drawn on bank
          <input name="bankName" required placeholder="e.g. BRAC Bank" className={field} />
        </label>
        <label className={label}>
          Date on cheque
          <input name="chequeDate" type="date" required defaultValue={today} className={field} />
        </label>
        <label className={label}>
          Amount (৳)
          <input name="amount" required inputMode="decimal" className={`${field} text-right`} />
        </label>
        <label className={label}>
          Party
          <select name="partyId" defaultValue="" className={field}>
            <option value="">None</option>
            {parties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Our bank account <span className="font-normal text-slate-500">(drawn on / deposited to)</span>
          <select name="bankAccountId" defaultValue="" className={field}>
            <option value="">Not yet</option>
            {banks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </label>
        <label className={`${label} sm:col-span-2`}>
          Notes
          <input name="notes" className={field} />
        </label>
      </div>
      {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      <button type="submit" disabled={pending} className="rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60">
        Save cheque
      </button>
    </form>
  );
}
