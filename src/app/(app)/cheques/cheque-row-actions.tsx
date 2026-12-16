"use client";

import { useActionState, useState } from "react";
import { chequeStatusAction } from "./actions";

const small = "rounded-lg border border-slate-300 px-2 py-1 text-xs";

/** Clear, bounce or cancel a pending cheque. */
export function ChequeRowActions({
  id,
  direction,
  today,
  canReverse,
}: {
  id: string;
  direction: "ISSUED" | "RECEIVED";
  today: string;
  /** A posted receipt is linked and can be reversed on bounce. */
  canReverse: boolean;
}) {
  const [state, formAction, pending] = useActionState(chequeStatusAction, undefined);
  const [mode, setMode] = useState<"none" | "clear" | "bounce" | "cancel">("none");

  if (state?.message) return <p className="text-xs text-green-700">{state.message}</p>;

  return (
    <div className="space-y-1">
      {mode === "none" ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setMode("clear")} className="text-xs text-brand-700 underline">
            Cleared
          </button>
          <button type="button" onClick={() => setMode("bounce")} className="text-xs text-red-700 underline">
            Bounced
          </button>
          {direction === "ISSUED" && (
            <button type="button" onClick={() => setMode("cancel")} className="text-xs text-slate-600 underline">
              Cancel
            </button>
          )}
        </div>
      ) : (
        <form action={formAction} className="flex flex-wrap items-center gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="intent" value={mode} />
          {mode !== "cancel" && <input type="date" name="date" defaultValue={today} aria-label="Date" className={small} />}
          {mode !== "clear" && <input name="reason" placeholder={mode === "bounce" ? "Why, e.g. insufficient funds" : "Why"} aria-label="Reason" className={small} />}
          {mode === "bounce" && canReverse && (
            <label className="flex items-center gap-1 text-xs">
              <input type="checkbox" name="reverse" defaultChecked /> Reverse the receipt
            </label>
          )}
          <button type="submit" disabled={pending} className="rounded-md bg-slate-900 px-2 py-1 text-xs text-white disabled:opacity-60">
            Save
          </button>
          <button type="button" onClick={() => setMode("none")} className="text-xs text-slate-500 underline">
            Back
          </button>
        </form>
      )}
      {state?.error && <p className="text-xs text-red-700">{state.error}</p>}
    </div>
  );
}
