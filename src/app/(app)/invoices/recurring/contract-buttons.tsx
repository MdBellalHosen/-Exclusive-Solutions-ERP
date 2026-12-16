"use client";

import { useActionState } from "react";
import { contractAction } from "../recurring-actions";

export function ContractButton({ intent, id, label, primary = false }: { intent: "generate" | "pause" | "resume"; id?: string; label: string; primary?: boolean }) {
  const [state, action, pending] = useActionState(contractAction, undefined);
  return (
    <form action={action} className="inline">
      <input type="hidden" name="intent" value={intent} />
      {id && <input type="hidden" name="id" value={id} />}
      <button
        type="submit"
        disabled={pending}
        className={
          primary
            ? "rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
            : "text-sm text-brand-700 underline disabled:opacity-60"
        }
      >
        {pending ? "…" : label}
      </button>
      {state?.error && <span className="ml-2 text-sm text-red-700">{state.error}</span>}
      {state?.message && <span className="ml-2 text-sm text-green-800">{state.message}</span>}
    </form>
  );
}
