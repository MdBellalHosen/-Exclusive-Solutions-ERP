"use client";

import { useActionState, useState } from "react";
import { decideClaimAction } from "../actions";

const STEP_TEXT = {
  MANAGER: "As the project's manager, check that this was spent for the project.",
  ACCOUNTS: "Check the receipt, the kind of expense and the project.",
  ADMIN: "This claim is above the approval limit.",
} as const;

export function DecideClaimForm({
  id,
  step,
  posts,
  amount,
}: {
  id: string;
  step: "MANAGER" | "ACCOUNTS" | "ADMIN";
  posts: boolean;
  amount: string;
}) {
  const [state, formAction, pending] = useActionState(decideClaimAction, undefined);
  const [rejecting, setRejecting] = useState(false);
  if (state?.message) return <p className="rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800">{state.message}</p>;

  return (
    <form action={formAction} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="intent" value={rejecting ? "reject" : "approve"} />
      <p className="text-sm text-slate-700">
        {STEP_TEXT[step]} {posts ? `Approving posts ${amount} to the books.` : ""}
      </p>
      {rejecting && (
        <label className="block text-sm font-medium text-slate-700">
          Why is it rejected?
          <input name="reason" required maxLength={300} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-base sm:text-sm" />
        </label>
      )}
      {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      <div className="flex flex-wrap gap-2">
        {rejecting ? (
          <>
            <button type="submit" disabled={pending} className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
              Reject claim
            </button>
            <button type="button" onClick={() => setRejecting(false)} className="rounded-md px-4 py-2 text-sm text-slate-600 underline">
              Back
            </button>
          </>
        ) : (
          <>
            <button type="submit" disabled={pending} className="rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60">
              {posts ? "Approve and post" : "Approve"}
            </button>
            <button type="button" onClick={() => setRejecting(true)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700">
              Reject…
            </button>
          </>
        )}
      </div>
    </form>
  );
}
