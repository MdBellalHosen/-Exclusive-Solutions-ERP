"use client";

import { useActionState } from "react";
import { refundAction } from "../../receipts/actions";

const field = "mt-1 block w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm";

export function RefundForm({
  customerId,
  available,
  accounts,
  today,
}: {
  customerId: string;
  available: string;
  accounts: { id: string; label: string }[];
  today: string;
}) {
  const [state, formAction, pending] = useActionState(refundAction, undefined);
  return (
    <form action={formAction} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
      <input type="hidden" name="customerId" value={customerId} />
      <h2 className="text-base font-semibold">Refund the customer&apos;s credit</h2>
      <p className="text-sm text-slate-600">
        Makes a draft payment voucher for up to ৳{available}. Post it from the voucher page; payments above the approval
        limit need an Admin.
      </p>
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="text-sm font-medium text-slate-700">
          Date
          <input type="date" name="date" required defaultValue={today} className={field} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Paid from
          <select name="paidFromAccountId" required className={field}>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">
          Amount (৳)
          <input name="amount" required inputMode="decimal" defaultValue={available} className={`${field} text-right`} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Cheque / transfer ref.
          <input name="reference" className={field} />
        </label>
      </div>
      {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
      >
        Draft refund
      </button>
    </form>
  );
}
