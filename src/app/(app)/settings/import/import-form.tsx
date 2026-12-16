"use client";

import { useActionState, useRef, useState } from "react";
import { IMPORT_KINDS, IMPORTS, type ImportKind } from "@/lib/import-templates";
import { importAction } from "./actions";

const field = "mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm";
const OUTCOME_STYLE = {
  ready: "text-slate-700",
  imported: "text-green-700",
  skipped: "text-slate-500",
  error: "text-red-700",
} as const;
const OUTCOME_LABEL = { ready: "Ready", imported: "Imported", skipped: "Skipped", error: "Problem" } as const;

export function ImportForm({ goLiveDate, canOpen }: { goLiveDate: string; canOpen: boolean }) {
  const [state, action, pending] = useActionState(importAction, undefined);
  const [kind, setKind] = useState<ImportKind>("customers");
  // Which button was pressed; set straight on the field so it is in the form data when it submits.
  const mode = useRef<HTMLInputElement>(null);
  const opening = kind === "opening-invoices" || kind === "opening-bills";
  const kinds = IMPORT_KINDS.filter((k) => canOpen || !k.startsWith("opening"));

  return (
    <div className="space-y-4">
      <form action={action} className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
        <input ref={mode} type="hidden" name="mode" defaultValue="check" />
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm font-medium text-slate-700">
            What to import
            <select name="kind" value={kind} onChange={(e) => setKind(e.target.value as ImportKind)} className={field}>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {IMPORTS[k].label}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium text-slate-700">
            CSV file
            <input name="file" type="file" required accept=".csv,text/csv" className="mt-1 block w-full text-sm" />
          </label>
          {opening && (
            <label className="text-sm font-medium text-slate-700">
              Go-live date
              <input name="goLiveDate" type="date" required defaultValue={goLiveDate} className={field} />
            </label>
          )}
        </div>
        <p className="text-xs text-slate-500">
          Columns: {IMPORTS[kind].columns.map((c) => ("required" in c && c.required ? `${c.header}*` : c.header)).join(", ")}.{" "}
          <a href={`/settings/import/template?kind=${kind}`} className="underline">
            Download the template
          </a>
          , fill it in Excel, and save it as CSV UTF-8.
        </p>
        <div className="flex gap-2">
          <button type="submit" onClick={() => {
              if (mode.current) mode.current.value = "check";
            }} disabled={pending} className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 disabled:opacity-60">
            Check the file
          </button>
          <button
            type="submit"
            onClick={() => {
              if (mode.current) mode.current.value = "import";
            }}
            disabled={pending}
            className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {pending ? "Working…" : "Import"}
          </button>
        </div>
      </form>

      {state?.error && <p className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">{state.error}</p>}
      {state?.results && state.counts && (
        <section className="space-y-2">
          <p className="text-sm text-slate-700">
            {state.mode === "check" ? "Checked, nothing saved: " : "Done: "}
            {state.mode === "check" ? `${state.counts.ready} ready` : `${state.counts.imported} imported`}, {state.counts.skipped} already in the system,{" "}
            <span className={state.counts.error ? "font-medium text-red-700" : ""}>{state.counts.error} with problems</span>.
            {state.mode === "import" && state.counts.error > 0 && " Fix those rows and import the same file again: rows already in are skipped."}
          </p>
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2">Row</th>
                  <th className="px-3 py-2">Record</th>
                  <th className="px-3 py-2">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.results.map((r) => (
                  <tr key={r.line}>
                    <td className="px-3 py-2 tabular-nums text-slate-500">{r.line}</td>
                    <td className="px-3 py-2">{r.label}</td>
                    <td className={`px-3 py-2 ${OUTCOME_STYLE[r.outcome]}`}>
                      <span className="font-medium">{OUTCOME_LABEL[r.outcome]}:</span> {r.message}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
