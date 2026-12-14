"use client";

import { useActionState } from "react";
import { CUSTOMER_TYPE_LABELS } from "@/lib/labels";
import { saveCustomerAction, setCustomerActiveAction } from "./actions";

export type CustomerValues = {
  id?: string;
  name: string;
  customerType: string;
  code: string;
  bin: string;
  tin: string;
  phone: string;
  email: string;
  address: string;
  contactPerson: string;
  creditLimit: string;
  withholdsVat: boolean;
  withholdsIncomeTax: boolean;
  notes: string;
};

const input =
  "mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600";
const label = "text-sm font-medium text-slate-700";

export function CustomerForm({ initial, canEdit }: { initial?: CustomerValues; canEdit: boolean }) {
  const [state, formAction, pending] = useActionState(saveCustomerAction, undefined);
  const v = initial;

  return (
    <form action={formAction} className="space-y-5 rounded-lg border border-slate-200 bg-white p-5">
      {v?.id && <input type="hidden" name="id" value={v.id} />}
      <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className={`${label} sm:col-span-2`}>
          Name
          <input name="name" required defaultValue={v?.name} className={input} />
        </label>
        <label className={label}>
          Type
          <select name="customerType" required defaultValue={v?.customerType ?? "COMMERCIAL"} className={input}>
            {Object.entries(CUSTOMER_TYPE_LABELS).map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Code <span className="font-normal text-slate-500">(optional)</span>
          <input name="code" defaultValue={v?.code} className={input} />
        </label>
        <label className={label}>
          BIN <span className="font-normal text-slate-500">(VAT number)</span>
          <input name="bin" defaultValue={v?.bin} className={input} />
        </label>
        <label className={label}>
          TIN
          <input name="tin" defaultValue={v?.tin} className={input} />
        </label>
        <label className={label}>
          Phone
          <input name="phone" type="tel" defaultValue={v?.phone} className={input} />
        </label>
        <label className={label}>
          Email
          <input name="email" type="email" defaultValue={v?.email} className={input} />
        </label>
        <label className={`${label} sm:col-span-2`}>
          Address <span className="font-normal text-slate-500">(printed on invoices)</span>
          <textarea name="address" rows={2} defaultValue={v?.address} className={input} />
        </label>
        <label className={label}>
          Contact person
          <input name="contactPerson" defaultValue={v?.contactPerson} className={input} />
        </label>
        <label className={label}>
          Credit limit (৳)
          <input name="creditLimit" inputMode="decimal" defaultValue={v?.creditLimit} className={input} />
        </label>
        <fieldset className="space-y-2 text-sm text-slate-700 sm:col-span-2 lg:col-span-4">
          <legend className={label}>When this customer pays us</legend>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="withholdsVat" defaultChecked={v?.withholdsVat} />
            They deduct VAT at source (VDS) and give a Mushak 6.6 certificate
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="withholdsIncomeTax" defaultChecked={v?.withholdsIncomeTax} />
            They deduct income tax at source (AIT)
          </label>
          <p className="text-xs text-slate-500">
            Government bodies and limited companies usually do both.
          </p>
        </fieldset>
        <label className={`${label} sm:col-span-2 lg:col-span-4`}>
          Notes
          <textarea name="notes" rows={2} defaultValue={v?.notes} className={input} />
        </label>
      </fieldset>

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

      {canEdit && (
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
        >
          {pending ? "Saving…" : v?.id ? "Save changes" : "Add customer"}
        </button>
      )}
    </form>
  );
}

export function CustomerActiveToggle({ id, active }: { id: string; active: boolean }) {
  const [state, formAction, pending] = useActionState(setCustomerActiveAction, undefined);
  return (
    <form action={formAction} className="flex flex-col items-end gap-1">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="active" value={active ? "false" : "true"} />
      <button type="submit" disabled={pending} className="text-sm text-slate-600 underline">
        {active ? "Deactivate customer" : "Reactivate customer"}
      </button>
      {state?.error && <p className="text-xs text-red-700">{state.error}</p>}
      {state?.message && <p className="text-xs text-green-700">{state.message}</p>}
    </form>
  );
}
