"use client";

import { useActionState, useState } from "react";
import { periodAction } from "./actions";

export function PeriodControls({ periodId, label, locked }: { periodId: string; label: string; locked: boolean }) {
  const [state, formAction, pending] = useActionState(periodAction, undefined);
  const [askReason, setAskReason] = useState(false);

  return (
    <div className="flex flex-col items-end gap-1">
      {locked ? (
        askReason ? (
          <form action={formAction} className="flex flex-wrap justify-end gap-2">
            <input type="hidden" name="intent" value="unlock" />
            <input type="hidden" name="periodId" value={periodId} />
            <input
              name="reason"
              required
              placeholder="Why unlock?"
              aria-label={`Reason to unlock ${label}`}
              className="w-48 rounded-lg border border-slate-300 px-2 py-1 text-sm"
            />
            <button type="submit" disabled={pending} className="text-sm font-medium text-brand-700">
              Unlock
            </button>
            <button type="button" onClick={() => setAskReason(false)} className="text-sm text-slate-500">
              Back
            </button>
          </form>
        ) : (
          <button type="button" onClick={() => setAskReason(true)} className="text-sm text-slate-600">
            Unlock…
          </button>
        )
      ) : (
        <form action={formAction}>
          <input type="hidden" name="intent" value="lock" />
          <input type="hidden" name="periodId" value={periodId} />
          <button
            type="submit"
            disabled={pending}
            onClick={(e) => {
              if (!window.confirm(`Lock ${label}? Nothing can be posted in it until an Admin unlocks it.`)) {
                e.preventDefault();
              }
            }}
            className="text-sm font-medium text-brand-700"
          >
            Lock
          </button>
        </form>
      )}
      {state?.error && (
        <p role="alert" className="max-w-xs text-right text-xs text-red-700">
          {state.error}
        </p>
      )}
    </div>
  );
}

export function AddFiscalYearButton({ date, label }: { date: string; label: string }) {
  const [state, formAction, pending] = useActionState(periodAction, undefined);
  return (
    <form action={formAction} className="flex flex-col items-end gap-1">
      <input type="hidden" name="intent" value="add-year" />
      <input type="hidden" name="date" value={date} />
      <button
        type="submit"
        disabled={pending}
        className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
      >
        Add fiscal year {label}
      </button>
      {state?.error && <p className="text-xs text-red-700">{state.error}</p>}
      {state?.message && <p className="text-xs text-green-700">{state.message}</p>}
    </form>
  );
}
