"use client";

import { useActionState, useState } from "react";
import { createAccountAction } from "./actions";

const FLAGS = [
  { name: "isCash", label: "Cash" },
  { name: "isBank", label: "Bank" },
  { name: "isMobileWallet", label: "Mobile wallet" },
  { name: "isReceivable", label: "Receivable" },
  { name: "isPayable", label: "Payable" },
  { name: "isTax", label: "Tax" },
] as const;

const input =
  "mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600";

export function AddAccountForm({ groups }: { groups: { id: string; label: string }[] }) {
  const [state, formAction, pending] = useActionState(createAccountAction, undefined);
  const [isGroup, setIsGroup] = useState(false);

  return (
    <form action={formAction} className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
      <h2 className="text-base font-semibold">Add an account</h2>
      <div className="grid gap-4 sm:grid-cols-4">
        <label className="text-sm font-medium text-slate-700 sm:col-span-2">
          Under group
          <select name="parentId" required className={input} defaultValue="">
            <option value="" disabled>
              Choose a group
            </option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">
          Code
          <input name="code" required inputMode="numeric" pattern="[0-9]{4,6}" placeholder="e.g. 6150" className={input} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Name
          <input name="name" required maxLength={120} className={input} />
        </label>
      </div>

      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" name="isGroup" checked={isGroup} onChange={(e) => setIsGroup(e.target.checked)} />
        This is a group (it organises other accounts and takes no postings)
      </label>

      {!isGroup && (
        <fieldset className="flex flex-wrap gap-4 text-sm text-slate-700">
          <legend className="mb-1 text-sm font-medium">Kind of account (optional)</legend>
          {FLAGS.map((flag) => (
            <label key={flag.name} className="flex items-center gap-2">
              <input type="checkbox" name={flag.name} />
              {flag.label}
            </label>
          ))}
        </fieldset>
      )}

      {state?.error && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
      {state?.message && (
        <p role="status" className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
          {state.message}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
      >
        {pending ? "Adding…" : "Add account"}
      </button>
    </form>
  );
}
