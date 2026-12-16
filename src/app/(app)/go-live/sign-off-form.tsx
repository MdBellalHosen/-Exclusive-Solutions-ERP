"use client";

import { useActionState } from "react";
import { signOffAction } from "./actions";

export function SignOffForm({ ready, signed }: { ready: boolean; signed: boolean }) {
  const [state, action, pending] = useActionState(signOffAction, undefined);
  return (
    <form action={action} className="space-y-3">
      <label className="block text-sm font-medium text-slate-700">
        Note <span className="font-normal text-slate-500">(optional, e.g. what you tested)</span>
        <input name="note" maxLength={300} className="mt-1 block w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
      </label>
      {state?.error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state?.message && <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{state.message}</p>}
      <button type="submit" disabled={pending || !ready} className="rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60">
        {signed ? "Sign off again" : "I confirm the system is ready to replace the old books"}
      </button>
    </form>
  );
}
