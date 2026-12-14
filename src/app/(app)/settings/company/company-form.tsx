"use client";

import { useActionState } from "react";
import { saveCompanyAction } from "./actions";

const input =
  "mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600";
const label = "text-sm font-medium text-slate-700";

export function CompanyForm({
  initial,
}: {
  initial: { name: string; bin: string; tin: string; address: string; phone: string; email: string };
}) {
  const [state, formAction, pending] = useActionState(saveCompanyAction, undefined);
  return (
    <form action={formAction} className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={`${label} sm:col-span-2`}>
          Company name
          <input name="name" required defaultValue={initial.name} className={input} />
        </label>
        <label className={label}>
          BIN
          <input name="bin" defaultValue={initial.bin} className={input} />
        </label>
        <label className={label}>
          TIN
          <input name="tin" defaultValue={initial.tin} className={input} />
        </label>
        <label className={`${label} sm:col-span-2`}>
          Address
          <textarea name="address" rows={2} defaultValue={initial.address} className={input} />
        </label>
        <label className={label}>
          Phone
          <input name="phone" defaultValue={initial.phone} className={input} />
        </label>
        <label className={label}>
          Email
          <input name="email" type="email" defaultValue={initial.email} className={input} />
        </label>
      </div>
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
        {pending ? "Saving…" : "Save"}
      </button>
    </form>
  );
}
