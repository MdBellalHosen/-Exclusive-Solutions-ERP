"use client";

import { useActionState, useState } from "react";
import { useT } from "@/components/lang";
import { saveProgressAction } from "../actions";

/** A slider for how much of the site work is finished. */
export function ProgressForm({ projectId, value }: { projectId: string; value: number }) {
  const { t } = useT();
  const [percent, setPercent] = useState(value);
  const [state, action, pending] = useActionState(saveProgressAction, undefined);
  return (
    <form action={action} className="rounded-2xl border border-slate-200/80 bg-white p-5">
      <input type="hidden" name="projectId" value={projectId} />
      <h2 className="text-base font-semibold">{t("Update progress")}</h2>
      <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-3">
        <label htmlFor="progress" className="text-sm text-slate-700">
          {t("How much of the site work is finished?")}
        </label>
        <input
          id="progress"
          name="progress"
          type="range"
          min={0}
          max={100}
          value={percent}
          onChange={(e) => setPercent(Number(e.target.value))}
          className="h-2 min-w-48 flex-1 cursor-pointer accent-green-600"
        />
        <output htmlFor="progress" className="w-14 text-right text-xl font-bold text-brand-800 tabular-nums">
          {percent}%
        </output>
        <button type="submit" disabled={pending} className="rounded-full bg-brand-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60">
          {pending ? t("Saving…") : t("Save progress")}
        </button>
      </div>
      {state?.error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      {state?.message && <p role="status" className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{t(state.message)}</p>}
    </form>
  );
}
