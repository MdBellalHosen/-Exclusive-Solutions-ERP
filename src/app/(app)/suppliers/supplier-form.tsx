"use client";

import { useActionState, useState } from "react";
import { saveSupplierAction, setSupplierActiveAction } from "./actions";

export type SupplierValues = {
  id?: string;
  name: string;
  code: string;
  isForeign: boolean;
  currency: string;
  bin: string;
  tin: string;
  phone: string;
  email: string;
  address: string;
  contactPerson: string;
  bankDetails: string;
  vdsRateCode: string;
  tdsRateCode: string;
  notes: string;
};

export type RateOption = { code: string; label: string };

const input =
  "mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600";
const label = "text-sm font-medium text-slate-700";
const hint = "font-normal text-slate-500";

export function SupplierForm({
  initial,
  canEdit,
  vdsRates,
  tdsRates,
}: {
  initial?: SupplierValues;
  canEdit: boolean;
  vdsRates: RateOption[];
  tdsRates: RateOption[];
}) {
  const [state, formAction, pending] = useActionState(saveSupplierAction, undefined);
  const v = initial;
  const [foreign, setForeign] = useState(v?.isForeign ?? false);

  return (
    <form action={formAction} className="space-y-5 rounded-lg border border-slate-200 bg-white p-5">
      {v?.id && <input type="hidden" name="id" value={v.id} />}
      <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className={`${label} sm:col-span-2`}>
          Name
          <input name="name" required defaultValue={v?.name} className={input} />
        </label>
        <label className={label}>
          Code <span className={hint}>(optional)</span>
          <input name="code" defaultValue={v?.code} className={input} />
        </label>
        <div className="flex items-end gap-3">
          <label className="flex items-center gap-2 pb-2 text-sm text-slate-700">
            <input type="checkbox" name="isForeign" checked={foreign} onChange={(e) => setForeign(e.target.checked)} />
            Foreign supplier
          </label>
          {foreign && (
            <label className={`${label} w-24`}>
              Currency
              <input name="currency" defaultValue={v?.isForeign ? v.currency : "USD"} maxLength={3} className={`${input} uppercase`} />
            </label>
          )}
        </div>
        {!foreign && (
          <label className={label}>
            BIN <span className={hint}>(VAT number)</span>
            <input name="bin" defaultValue={v?.bin} className={input} />
          </label>
        )}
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
          Address
          <textarea name="address" rows={2} defaultValue={v?.address} className={input} />
        </label>
        <label className={label}>
          Contact person
          <input name="contactPerson" defaultValue={v?.contactPerson} className={input} />
        </label>
        <label className={`${label} sm:col-span-2 lg:col-span-1`}>
          Bank details <span className={hint}>(for payments)</span>
          <textarea name="bankDetails" rows={2} defaultValue={v?.bankDetails} className={input} />
        </label>
        <fieldset className="grid gap-4 sm:col-span-2 sm:grid-cols-2 lg:col-span-4">
          <legend className={label}>When we pay this supplier</legend>
          {!foreign && (
            <label className={label}>
              VAT to deduct at source (VDS)
              <select name="vdsRateCode" defaultValue={v?.vdsRateCode ?? ""} className={input}>
                <option value="">None (e.g. a manufacturer giving Mushak 6.3)</option>
                {vdsRates.map((rate) => (
                  <option key={rate.code} value={rate.code}>
                    {rate.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className={label}>
            Income tax to deduct at source (TDS)
            <select name="tdsRateCode" defaultValue={v?.tdsRateCode ?? ""} className={input}>
              <option value="">None</option>
              {tdsRates.map((rate) => (
                <option key={rate.code} value={rate.code}>
                  {rate.label}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs text-slate-500 sm:col-span-2">
            The rates live under Settings → Tax rates with their effective dates. Confirm each supplier&apos;s category
            with the VAT and tax consultant.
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
          {pending ? "Saving…" : v?.id ? "Save changes" : "Add supplier"}
        </button>
      )}
    </form>
  );
}

export function SupplierActiveToggle({ id, active }: { id: string; active: boolean }) {
  const [state, formAction, pending] = useActionState(setSupplierActiveAction, undefined);
  return (
    <form action={formAction} className="flex flex-col items-end gap-1">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="active" value={active ? "false" : "true"} />
      <button type="submit" disabled={pending} className="text-sm text-slate-600 underline">
        {active ? "Deactivate supplier" : "Reactivate supplier"}
      </button>
      {state?.error && <p className="text-xs text-red-700">{state.error}</p>}
      {state?.message && <p className="text-xs text-green-700">{state.message}</p>}
    </form>
  );
}
