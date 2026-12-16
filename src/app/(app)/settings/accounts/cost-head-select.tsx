"use client";

import { useActionState, useRef } from "react";
import { COST_HEAD_LABELS, COST_HEADS } from "@/lib/project-costing";
import { setCostHeadAction } from "./actions";

/** Which project budget head a cost account counts against. Saves as soon as it changes. */
export function CostHeadSelect({ id, value }: { id: string; value: string | null }) {
  const [state, action, pending] = useActionState(setCostHeadAction, undefined);
  const form = useRef<HTMLFormElement>(null);
  return (
    <form ref={form} action={action} className="inline-flex flex-col">
      <input type="hidden" name="id" value={id} />
      <select
        name="costHead"
        defaultValue={value ?? ""}
        disabled={pending}
        aria-label="Project budget head"
        onChange={() => form.current?.requestSubmit()}
        className="rounded border border-slate-300 px-1 py-0.5 text-xs text-slate-700"
      >
        <option value="">Budget head: Other</option>
        {COST_HEADS.map((head) => (
          <option key={head} value={head}>
            Budget head: {COST_HEAD_LABELS[head].split(" (")[0]}
          </option>
        ))}
      </select>
      {state?.error && <span className="text-xs text-red-700">{state.error}</span>}
    </form>
  );
}
