"use client";

import { useActionState } from "react";
import { Eraser } from "lucide-react";
import { clearAllEntriesAction } from "@/app/(app)/admin-actions";

export function ClearForm({ parties, projects }: { parties: number; projects: number }) {
  const [state, formAction, pending] = useActionState(clearAllEntriesAction, undefined);
  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        if (!window.confirm("Clear all entries now? This cannot be undone.")) event.preventDefault();
      }}
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
    >
      {state?.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          {state.error}
        </p>
      )}
      {state?.done && (
        <p role="status" className="rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800">
          {state.done}
        </p>
      )}
      <fieldset className="space-y-2 text-sm">
        <legend className="font-medium text-slate-700">Also remove</legend>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="parties" className="size-4" />
          All customers, suppliers and employees ({parties})
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="projects" className="size-4" />
          All projects, with milestones and budgets ({projects})
        </label>
      </fieldset>
      <label className="block text-sm font-medium text-slate-700">
        Type the word <span className="font-mono font-semibold">CLEAR</span> to confirm (not &ldquo;Yes&rdquo;)
        <input
          name="confirm"
          required
          autoComplete="off"
          placeholder="CLEAR"
          pattern="[Cc][Ll][Ee][Aa][Rr]"
          title="Type the word CLEAR (not Yes) to confirm."
          className="mt-1 block w-48 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-sm"
        />
      </label>
      <button
        type="submit"
        disabled={pending}
        className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700 disabled:opacity-60"
      >
        <Eraser aria-hidden="true" className="size-4" />
        {pending ? "Clearing…" : "Clear all entries"}
      </button>
    </form>
  );
}
