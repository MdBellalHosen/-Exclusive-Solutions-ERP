"use client";

import { useActionState, useState } from "react";
import { openingAdvanceAction, openingBillAction, openingInvoiceAction, removeOpeningAction, type OpeningActionState } from "./actions";

const field = "mt-1 block w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm";
const label = "text-sm font-medium text-slate-700";
const button = "rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60";

type Option = { id: string; label: string };

function Feedback({ state }: { state: OpeningActionState }) {
  if (state?.error) return <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>;
  if (state?.message) return <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{state.message}</p>;
  return null;
}

function Select({ name, options, placeholder, required = true, onChange }: { name: string; options: Option[]; placeholder: string; required?: boolean; onChange?: (value: string) => void }) {
  return (
    <select name={name} required={required} defaultValue="" onChange={(e) => onChange?.(e.target.value)} className={field}>
      <option value="" disabled={required}>
        {placeholder}
      </option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function OpeningInvoiceForm({ goLiveDate, customers, projects }: { goLiveDate: string; customers: Option[]; projects: Option[] }) {
  const [state, action, pending] = useActionState(openingInvoiceAction, undefined);
  return (
    <form action={action} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold">Add an unpaid customer invoice</h2>
      <input type="hidden" name="goLiveDate" value={goLiveDate} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className={label}>
          Customer
          <Select name="customerId" options={customers} placeholder="Choose…" />
        </label>
        <label className={label}>
          Old invoice number
          <input name="number" required maxLength={60} className={field} />
        </label>
        <label className={label}>
          Invoice date
          <input name="date" type="date" required max={goLiveDate} className={field} />
        </label>
        <label className={label}>
          Due date <span className="font-normal text-slate-500">(optional)</span>
          <input name="dueDate" type="date" className={field} />
        </label>
        <label className={label}>
          Still owed ৳ <span className="font-normal text-slate-500">(retention apart)</span>
          <input name="amount" inputMode="decimal" className={`${field} text-right`} />
        </label>
        <label className={label}>
          Retention held ৳
          <input name="retention" inputMode="decimal" className={`${field} text-right`} />
        </label>
        <label className={label}>
          Project <span className="font-normal text-slate-500">(optional)</span>
          <Select name="projectId" options={projects} placeholder="None" required={false} />
        </label>
      </div>
      <Feedback state={state} />
      <button type="submit" disabled={pending} className={button}>
        Bring forward
      </button>
    </form>
  );
}

export function OpeningBillForm({
  goLiveDate,
  suppliers,
  projects,
}: {
  goLiveDate: string;
  suppliers: (Option & { currency: string })[];
  projects: Option[];
}) {
  const [state, action, pending] = useActionState(openingBillAction, undefined);
  const [supplierId, setSupplierId] = useState("");
  const currency = suppliers.find((s) => s.id === supplierId)?.currency ?? "BDT";
  return (
    <form action={action} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold">Add an unpaid supplier bill</h2>
      <input type="hidden" name="goLiveDate" value={goLiveDate} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className={label}>
          Supplier
          <Select name="supplierId" options={suppliers} placeholder="Choose…" onChange={setSupplierId} />
        </label>
        <label className={label}>
          Supplier&apos;s invoice number
          <input name="number" required maxLength={60} className={field} />
        </label>
        <label className={label}>
          Bill date
          <input name="date" type="date" required max={goLiveDate} className={field} />
        </label>
        <label className={label}>
          Due date <span className="font-normal text-slate-500">(optional)</span>
          <input name="dueDate" type="date" className={field} />
        </label>
        {currency === "BDT" ? (
          <label className={label}>
            Still owed ৳
            <input name="amount" required inputMode="decimal" className={`${field} text-right`} />
          </label>
        ) : (
          <>
            <label className={label}>
              Still owed ({currency})
              <input name="foreignAmount" required inputMode="decimal" className={`${field} text-right`} />
            </label>
            <label className={label}>
              Booked at (৳ per {currency})
              <input name="fxRate" required inputMode="decimal" className={`${field} text-right`} />
            </label>
          </>
        )}
        <label className={label}>
          Project <span className="font-normal text-slate-500">(optional)</span>
          <Select name="projectId" options={projects} placeholder="None" required={false} />
        </label>
      </div>
      <Feedback state={state} />
      <button type="submit" disabled={pending} className={button}>
        Bring forward
      </button>
    </form>
  );
}

const ADVANCE_TEXT = {
  CUSTOMER: { party: "Customer", amount: "Advance received from them ৳" },
  SUPPLIER: { party: "Supplier", amount: "Advance paid to them ৳" },
  STAFF: { party: "Employee", amount: "Held by them ৳ (negative if we owe them)" },
} as const;

export function OpeningAdvanceForm({
  goLiveDate,
  parties,
}: {
  goLiveDate: string;
  parties: Record<keyof typeof ADVANCE_TEXT, Option[]>;
}) {
  const [state, action, pending] = useActionState(openingAdvanceAction, undefined);
  const [kind, setKind] = useState<keyof typeof ADVANCE_TEXT>("CUSTOMER");
  return (
    <form action={action} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <h2 className="text-sm font-semibold">Add an advance</h2>
      <input type="hidden" name="goLiveDate" value={goLiveDate} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className={label}>
          Whose
          <select name="kind" value={kind} onChange={(e) => setKind(e.target.value as keyof typeof ADVANCE_TEXT)} className={field}>
            <option value="CUSTOMER">A customer paid us in advance</option>
            <option value="SUPPLIER">We paid a supplier in advance</option>
            <option value="STAFF">An employee holds petty cash or an advance</option>
          </select>
        </label>
        <label className={label}>
          {ADVANCE_TEXT[kind].party}
          <Select key={kind} name="partyId" options={parties[kind]} placeholder="Choose…" />
        </label>
        <label className={label}>
          {ADVANCE_TEXT[kind].amount}
          <input name="amount" required inputMode="decimal" className={`${field} text-right`} />
        </label>
        <label className={label}>
          Note <span className="font-normal text-slate-500">(optional)</span>
          <input name="note" maxLength={120} className={field} />
        </label>
      </div>
      <Feedback state={state} />
      <button type="submit" disabled={pending} className={button}>
        Bring forward
      </button>
    </form>
  );
}

export function RemoveOpeningButton({ voucherId }: { voucherId: string }) {
  const [state, action, pending] = useActionState(removeOpeningAction, undefined);
  return (
    <form action={action} className="inline">
      <input type="hidden" name="voucherId" value={voucherId} />
      <button
        type="submit"
        disabled={pending}
        onClick={(e) => {
          if (!window.confirm("Remove this opening entry? Its voucher is reversed.")) e.preventDefault();
        }}
        className="text-xs text-red-700 underline disabled:opacity-60"
      >
        Remove
      </button>
      {state?.error && <span className="ml-2 text-xs text-red-700">{state.error}</span>}
    </form>
  );
}
