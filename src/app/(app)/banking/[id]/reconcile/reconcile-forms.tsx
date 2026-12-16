"use client";

import { useActionState, useState } from "react";
import { reconcileAction } from "./actions";

const button = "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-60";
const small = "rounded-lg border border-slate-300 px-2 py-1 text-xs";

function Feedback({ state }: { state: { error?: string; message?: string } | undefined }) {
  if (state?.error) return <p role="alert" className="text-sm text-red-700">{state.error}</p>;
  if (state?.message) return <p role="status" className="text-sm text-green-700">{state.message}</p>;
  return null;
}

export function ImportStatementForm({ accountId }: { accountId: string }) {
  const [state, formAction, pending] = useActionState(reconcileAction, undefined);
  const [paste, setPaste] = useState(false);
  return (
    <form action={formAction} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 print:hidden">
      <input type="hidden" name="accountId" value={accountId} />
      <input type="hidden" name="intent" value="import" />
      <div className="flex flex-wrap items-end gap-3">
        {paste ? (
          <textarea name="csv" rows={4} placeholder="Paste the statement rows, with the heading row" className="min-w-80 flex-1 rounded-lg border border-slate-300 p-2 font-mono text-xs" />
        ) : (
          <label className="text-sm font-medium text-slate-700">
            Bank statement (CSV)
            <input type="file" name="file" accept=".csv,text/csv" className="mt-1 block text-sm" />
          </label>
        )}
        <button type="submit" disabled={pending} className="rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60">
          {pending ? "Importing…" : "Import and match"}
        </button>
        <button type="button" onClick={() => setPaste(!paste)} className="text-sm text-slate-600 underline">
          {paste ? "Upload a file instead" : "Paste instead"}
        </button>
      </div>
      <p className="text-xs text-slate-500">
        Columns are found by their headings: date, description or particulars, cheque or reference, withdrawal and deposit
        (or debit and credit, or one amount), balance. Lines already imported are skipped.
      </p>
      <Feedback state={state} />
    </form>
  );
}

export function SimpleAction({ accountId, intent, label, fields = {}, className = button }: { accountId: string; intent: string; label: string; fields?: Record<string, string>; className?: string }) {
  const [state, formAction, pending] = useActionState(reconcileAction, undefined);
  return (
    <form action={formAction} className="inline-flex flex-col gap-1 print:hidden">
      <input type="hidden" name="accountId" value={accountId} />
      <input type="hidden" name="intent" value={intent} />
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <button type="submit" disabled={pending} className={className}>
        {label}
      </button>
      {state?.error && <span className="text-xs text-red-700">{state.error}</span>}
    </form>
  );
}

export function UnmatchedLineActions({
  accountId,
  lineId,
  candidates,
  bookAccounts,
}: {
  accountId: string;
  lineId: string;
  candidates: { id: string; label: string }[];
  bookAccounts: { id: string; label: string }[];
}) {
  const [state, formAction, pending] = useActionState(reconcileAction, undefined);
  const [intent, setIntent] = useState(candidates.length ? "match" : "book");
  return (
    <form action={formAction} className="flex flex-wrap items-center gap-2 print:hidden">
      <input type="hidden" name="accountId" value={accountId} />
      <input type="hidden" name="lineId" value={lineId} />
      <input type="hidden" name="intent" value={intent} />
      <select aria-label="What to do" value={intent} onChange={(e) => setIntent(e.target.value)} className={small}>
        {candidates.length > 0 && <option value="match">Match to</option>}
        <option value="book">Book to</option>
      </select>
      {intent === "match" ? (
        <select name="entryId" aria-label="Book entry" className={small}>
          {candidates.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      ) : (
        <select name="bookAccountId" aria-label="Account" className={small} defaultValue="">
          <option value="">Bank charges / other income</option>
          {bookAccounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </select>
      )}
      <button type="submit" disabled={pending} className="rounded-md bg-slate-900 px-2 py-1 text-xs text-white disabled:opacity-60">
        Save
      </button>
      {state?.error && <span className="w-full text-xs text-red-700">{state.error}</span>}
      {state?.message && <span className="w-full text-xs text-green-700">{state.message}</span>}
    </form>
  );
}

export function CompleteForm({ accountId, statementDate, statementBalance, ready }: { accountId: string; statementDate: string; statementBalance: string; ready: boolean }) {
  const [state, formAction, pending] = useActionState(reconcileAction, undefined);
  return (
    <form action={formAction} className="space-y-2 print:hidden">
      <input type="hidden" name="accountId" value={accountId} />
      <input type="hidden" name="intent" value="complete" />
      <input type="hidden" name="statementDate" value={statementDate} />
      <input type="hidden" name="statementBalance" value={statementBalance} />
      <button type="submit" disabled={pending || !ready} className="rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50">
        Complete reconciliation
      </button>
      {!ready && <p className="text-xs text-slate-500">Match or book every bank line and clear the difference first.</p>}
      <Feedback state={state} />
    </form>
  );
}
