"use client";

import { useActionState } from "react";
import { createEmployeeAction, moveAdvanceAction, updateEmployeeAction } from "./actions";

const field = "mt-1 block w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm";
const label = "text-sm font-medium text-slate-700";
const button = "rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60";

type Option = { id: string; label: string };

function Feedback({ state }: { state: { error?: string; message?: string } | undefined }) {
  if (state?.error) return <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>;
  if (state?.message) return <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{state.message}</p>;
  return null;
}

function LoginSelect({ logins, defaultValue }: { logins: Option[]; defaultValue?: string | null }) {
  return (
    <label className={label}>
      Login <span className="font-normal text-slate-500">(to submit their own expenses)</span>
      <select name="userId" defaultValue={defaultValue ?? ""} className={field}>
        <option value="">None</option>
        {logins.map((l) => (
          <option key={l.id} value={l.id}>
            {l.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function AddEmployeeForm({ logins }: { logins: Option[] }) {
  const [state, formAction, pending] = useActionState(createEmployeeAction, undefined);
  return (
    <form action={formAction} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold">Add an employee</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={label}>
          Name
          <input name="name" required maxLength={120} className={field} />
        </label>
        <label className={label}>
          Phone
          <input name="phone" inputMode="tel" className={field} />
        </label>
        <LoginSelect logins={logins} />
      </div>
      <Feedback state={state} />
      <button type="submit" disabled={pending} className={button}>
        Add employee
      </button>
    </form>
  );
}

export function EditEmployeeForm({
  employee,
  logins,
}: {
  employee: { id: string; name: string; phone: string | null; userId: string | null; active: boolean };
  logins: Option[];
}) {
  const [state, formAction, pending] = useActionState(updateEmployeeAction, undefined);
  return (
    <form action={formAction} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold">Details</h2>
      <input type="hidden" name="id" value={employee.id} />
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={label}>
          Name
          <input name="name" required maxLength={120} defaultValue={employee.name} className={field} />
        </label>
        <label className={label}>
          Phone
          <input name="phone" inputMode="tel" defaultValue={employee.phone ?? ""} className={field} />
        </label>
        <LoginSelect logins={logins} defaultValue={employee.userId} />
      </div>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" name="active" defaultChecked={employee.active} /> Active
      </label>
      <Feedback state={state} />
      <button type="submit" disabled={pending} className={button}>
        Save
      </button>
    </form>
  );
}

export function AdvanceForm({ employeeId, today, accounts }: { employeeId: string; today: string; accounts: Option[] }) {
  const [state, formAction, pending] = useActionState(moveAdvanceAction, undefined);
  return (
    <form action={formAction} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold">Petty cash and advances</h2>
      <input type="hidden" name="employeeId" value={employeeId} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className={label}>
          What happened
          <select name="direction" defaultValue="GIVE" className={field}>
            <option value="GIVE">We gave them money (petty cash, advance, or paying back their own spending)</option>
            <option value="RETURN">They returned unused money</option>
          </select>
        </label>
        <label className={label}>
          Amount (৳)
          <input name="amount" required inputMode="decimal" className={`${field} text-right`} />
        </label>
        <label className={label}>
          Date
          <input name="date" type="date" required defaultValue={today} className={field} />
        </label>
        <label className={label}>
          Cash, bank or wallet
          <select name="accountId" required defaultValue="" className={field}>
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
        <label className={label}>
          Reference <span className="font-normal text-slate-500">(optional)</span>
          <input name="reference" maxLength={80} className={field} />
        </label>
      </div>
      <Feedback state={state} />
      <button type="submit" disabled={pending} className={button}>
        Save
      </button>
    </form>
  );
}
