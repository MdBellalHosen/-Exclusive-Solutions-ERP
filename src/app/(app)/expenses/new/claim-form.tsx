"use client";

import { useActionState, useState } from "react";
import { submitClaimAction } from "../actions";

const field = "mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-base sm:text-sm";
const label = "block text-sm font-medium text-slate-700";
const MAX_BYTES = 3 * 1024 * 1024;

type Option = { id: string; label: string };

export function ClaimForm({
  today,
  accounts,
  projects,
  employees,
  moneyAccounts,
  ownEmployeeId,
  projectRequired,
}: {
  today: string;
  accounts: Option[];
  projects: Option[];
  employees: Option[];
  moneyAccounts: Option[];
  ownEmployeeId: string | null;
  projectRequired: boolean;
}) {
  const [state, formAction, pending] = useActionState(submitClaimAction, undefined);
  const [paidFrom, setPaidFrom] = useState("EMPLOYEE");
  const [fileError, setFileError] = useState<string | null>(null);

  return (
    <form action={formAction} className="space-y-4 rounded-lg border border-slate-200 bg-white p-4 sm:p-5">
      <label className={label}>
        Amount (৳)
        <input name="amount" required inputMode="decimal" autoComplete="off" placeholder="0.00" className={`${field} text-lg`} />
      </label>
      <label className={label}>
        What was it for?
        <input name="description" required maxLength={300} placeholder="e.g. CNG to Savar site, cable ties" className={field} />
      </label>
      <label className={label}>
        Kind of expense
        <select name="expenseAccountId" required defaultValue="" className={field}>
          <option value="" disabled>
            Choose…
          </option>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </select>
      </label>
      {projects.length > 0 && (
        <label className={label}>
          Project {projectRequired ? "" : <span className="font-normal text-slate-500">(if it was for one)</span>}
          <select name="projectId" required={projectRequired} defaultValue="" className={field}>
            <option value="">{projectRequired ? "Choose…" : "Office / no project"}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className={label}>
        Date
        <input name="date" type="date" required defaultValue={today} max={today} className={field} />
      </label>

      {moneyAccounts.length > 0 && (
        <label className={label}>
          Who paid
          <select name="paidFrom" value={paidFrom} onChange={(e) => setPaidFrom(e.target.value)} className={field}>
            <option value="EMPLOYEE">An employee (from petty cash, an advance or own money)</option>
            {moneyAccounts.map((m) => (
              <option key={m.id} value={m.id}>
                The company, from {m.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {moneyAccounts.length === 0 && <input type="hidden" name="paidFrom" value="EMPLOYEE" />}
      {paidFrom === "EMPLOYEE" && employees.length > 0 && (
        <label className={label}>
          Employee
          <select name="employeeId" required defaultValue={ownEmployeeId ?? ""} className={field}>
            <option value="" disabled>
              Choose…
            </option>
            {employees.map((e) => (
              <option key={e.id} value={e.id}>
                {e.label}
              </option>
            ))}
          </select>
        </label>
      )}

      <label className={label}>
        Receipt photo <span className="font-normal text-slate-500">(JPG, PNG or PDF, up to 3 MB)</span>
        <input
          name="receipt"
          type="file"
          accept="image/*,application/pdf"
          onChange={(e) => {
            const file = e.target.files?.[0];
            setFileError(file && file.size > MAX_BYTES ? "This file is larger than 3 MB. Take the photo at a lower size." : null);
          }}
          className="mt-1 block w-full text-sm text-slate-700 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm"
        />
      </label>
      {fileError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{fileError}</p>}
      {state?.error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
      <button
        type="submit"
        disabled={pending || fileError !== null}
        className="w-full rounded-md bg-brand-600 px-4 py-3 text-base font-medium text-white hover:bg-brand-700 disabled:opacity-60 sm:w-auto sm:py-2 sm:text-sm"
      >
        {pending ? "Sending…" : "Submit for approval"}
      </button>
    </form>
  );
}
