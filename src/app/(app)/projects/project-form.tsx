"use client";

import { useActionState } from "react";
import { PROJECT_STATUS_LABELS, PROJECT_TYPE_LABELS } from "@/lib/labels";
import { saveProjectAction } from "./actions";

export type ProjectValues = {
  id?: string;
  code: string;
  name: string;
  customerId: string;
  type: string;
  status: string;
  capacityKw: string;
  capacityKwh: string;
  district: string;
  siteAddress: string;
  contractValue: string;
  retentionPercent: string;
  defectLiabilityMonths: string;
  startDate: string;
  commissioningDate: string;
  managerId: string;
  notes: string;
};

export type Option = { id: string; label: string };

const input =
  "mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600";
const label = "text-sm font-medium text-slate-700";
const hint = "font-normal text-slate-500";

export function ProjectForm({
  initial,
  customers,
  managers,
  canEdit,
}: {
  initial?: ProjectValues;
  customers: Option[];
  managers: Option[];
  canEdit: boolean;
}) {
  const [state, formAction, pending] = useActionState(saveProjectAction, undefined);
  const v = initial;

  return (
    <form action={formAction} className="space-y-5 rounded-lg border border-slate-200 bg-white p-5">
      {v?.id && <input type="hidden" name="id" value={v.id} />}
      <fieldset disabled={!canEdit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className={label}>
          Code
          <input name="code" required defaultValue={v?.code} placeholder="PRJ-2026-014" className={`${input} uppercase`} />
        </label>
        <label className={`${label} sm:col-span-2`}>
          Name
          <input name="name" required defaultValue={v?.name} placeholder="1.2 MW rooftop, Chattogram" className={input} />
        </label>
        <label className={label}>
          Status
          <select name="status" defaultValue={v?.status ?? "PLANNED"} className={input}>
            {Object.entries(PROJECT_STATUS_LABELS).map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </select>
        </label>
        <label className={`${label} sm:col-span-2`}>
          Customer
          <select name="customerId" defaultValue={v?.customerId ?? ""} className={input}>
            <option value="">Not chosen yet</option>
            {customers.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.label}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Type
          <select name="type" required defaultValue={v?.type ?? "ROOFTOP"} className={input}>
            {Object.entries(PROJECT_TYPE_LABELS).map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Project manager
          <select name="managerId" defaultValue={v?.managerId ?? ""} className={input}>
            <option value="">None</option>
            {managers.map((manager) => (
              <option key={manager.id} value={manager.id}>
                {manager.label}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Capacity <span className={hint}>(kW)</span>
          <input name="capacityKw" inputMode="decimal" defaultValue={v?.capacityKw} className={input} />
        </label>
        <label className={label}>
          Storage <span className={hint}>(kWh)</span>
          <input name="capacityKwh" inputMode="decimal" defaultValue={v?.capacityKwh} className={input} />
        </label>
        <label className={label}>
          District
          <input name="district" defaultValue={v?.district} className={input} />
        </label>
        <label className={label}>
          Contract value <span className={hint}>(৳, before VAT)</span>
          <input name="contractValue" inputMode="decimal" defaultValue={v?.contractValue} className={input} />
        </label>
        <label className={`${label} sm:col-span-2`}>
          Site address
          <textarea name="siteAddress" rows={2} defaultValue={v?.siteAddress} className={input} />
        </label>
        <label className={label}>
          Retention <span className={hint}>(% held back on each invoice)</span>
          <input name="retentionPercent" inputMode="decimal" defaultValue={v?.retentionPercent} placeholder="5" className={input} />
        </label>
        <label className={label}>
          Defect liability <span className={hint}>(months)</span>
          <input name="defectLiabilityMonths" inputMode="numeric" defaultValue={v?.defectLiabilityMonths} placeholder="12" className={input} />
        </label>
        <label className={label}>
          Start date
          <input name="startDate" type="date" defaultValue={v?.startDate} className={input} />
        </label>
        <label className={label}>
          Commissioning date
          <input name="commissioningDate" type="date" defaultValue={v?.commissioningDate} className={input} />
        </label>
        <label className={`${label} sm:col-span-2`}>
          Notes
          <textarea name="notes" rows={2} defaultValue={v?.notes} className={input} />
        </label>
      </fieldset>

      {canEdit && (
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={pending}
            className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {pending ? "Saving…" : v?.id ? "Save changes" : "Add project"}
          </button>
          {state?.error && (
            <p role="alert" className="text-sm text-red-700">
              {state.error}
            </p>
          )}
          {state?.message && <p className="text-sm text-green-700">{state.message}</p>}
        </div>
      )}
    </form>
  );
}
