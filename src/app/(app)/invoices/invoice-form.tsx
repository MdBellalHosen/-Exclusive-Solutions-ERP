"use client";

import { useActionState, useState } from "react";
import type { InvoiceFormLine, InvoiceFormValues } from "@/lib/invoice-form";
import { invoiceAmounts, lineAmounts } from "@/lib/invoice-math";
import { formatTaka } from "@/lib/money";
import { saveInvoiceAction } from "./actions";
import type { InvoiceFormOptions } from "./form-data";

type Line = InvoiceFormLine & { key: number };

const field =
  "block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600";
const label = "text-sm font-medium text-slate-700";

export function InvoiceForm({
  options,
  today,
  invoiceId,
  initial,
}: {
  options: InvoiceFormOptions;
  today: string;
  invoiceId?: string;
  initial?: InvoiceFormValues;
}) {
  const [state, formAction, pending] = useActionState(saveInvoiceAction, undefined);
  const defaultVat = options.vatRates.find((rate) => Number(rate.rate) === 15)?.id ?? "";
  const defaultIncome = options.incomeAccounts.find((a) => a.code === "4300")?.id ?? options.incomeAccounts[0]?.id ?? "";
  const blankLine = (key: number): Line => ({
    key,
    description: "",
    unit: "pcs",
    quantity: "1",
    unitPrice: "",
    discount: "",
    vatRateId: defaultVat,
    incomeAccountId: defaultIncome,
  });

  const [header, setHeader] = useState({
    customerId: initial?.customerId ?? "",
    projectId: initial?.projectId ?? "",
    date: initial?.date ?? today,
    dueDate: initial?.dueDate ?? "",
    retentionPercent: initial?.retentionPercent ?? "",
    notes: initial?.notes ?? "",
  });
  const [lines, setLines] = useState<Line[]>(() =>
    initial?.lines.length ? initial.lines.map((line, i) => ({ ...line, key: i })) : [blankLine(0)],
  );
  const [nextKey, setNextKey] = useState(lines.length);

  const rateOf = (id: string) => options.vatRates.find((rate) => rate.id === id)?.rate ?? null;
  const lineTotal = (line: Line) => {
    try {
      return lineAmounts({ quantity: line.quantity, unitPrice: line.unitPrice || "0", discount: line.discount, vatRate: rateOf(line.vatRateId) });
    } catch {
      return null;
    }
  };
  let totals = null;
  try {
    totals = invoiceAmounts(
      lines.map((line) => ({ quantity: line.quantity, unitPrice: line.unitPrice || "0", discount: line.discount, vatRate: rateOf(line.vatRateId) })),
      header.retentionPercent || null,
    );
  } catch {
    totals = null;
  }

  const projects = options.projects.filter((p) => !p.customerId || p.customerId === header.customerId);
  const update = (key: number, change: Partial<InvoiceFormLine>) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...change } : line)));

  const payload = JSON.stringify({
    ...header,
    lines: lines.map((line) => ({
      description: line.description,
      unit: line.unit,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discount: line.discount,
      vatRateId: line.vatRateId,
      incomeAccountId: line.incomeAccountId,
    })),
  });

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="payload" value={payload} />
      {invoiceId && <input type="hidden" name="invoiceId" value={invoiceId} />}

      <section className="grid gap-4 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-4">
        <label className={`${label} sm:col-span-2`}>
          Customer
          <select
            required
            value={header.customerId}
            onChange={(e) => setHeader({ ...header, customerId: e.target.value, projectId: "" })}
            className={`mt-1 ${field}`}
          >
            <option value="">Choose a customer</option>
            {options.customers.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.label}
              </option>
            ))}
          </select>
        </label>
        <label className={`${label} sm:col-span-2`}>
          Project <span className="font-normal text-slate-500">(optional)</span>
          <select
            value={header.projectId}
            onChange={(e) => setHeader({ ...header, projectId: e.target.value })}
            className={`mt-1 ${field}`}
          >
            <option value="">None</option>
            {projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.label}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Invoice date
          <input type="date" required value={header.date} onChange={(e) => setHeader({ ...header, date: e.target.value })} className={`mt-1 ${field}`} />
        </label>
        <label className={label}>
          Due date
          <input type="date" value={header.dueDate} onChange={(e) => setHeader({ ...header, dueDate: e.target.value })} className={`mt-1 ${field}`} />
        </label>
        <label className={label}>
          Retention %
          <input
            inputMode="decimal"
            placeholder="0"
            value={header.retentionPercent}
            onChange={(e) => setHeader({ ...header, retentionPercent: e.target.value })}
            className={`mt-1 ${field}`}
          />
        </label>
        <label className={label}>
          Notes
          <input value={header.notes} onChange={(e) => setHeader({ ...header, notes: e.target.value })} className={`mt-1 ${field}`} />
        </label>
      </section>

      <section className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full min-w-[1100px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-2 py-2">Description</th>
              <th className="w-20 px-2 py-2">Unit</th>
              <th className="w-24 px-2 py-2 text-right">Qty</th>
              <th className="w-32 px-2 py-2 text-right">Unit price ৳</th>
              <th className="w-28 px-2 py-2 text-right">Discount ৳</th>
              <th className="w-40 px-2 py-2">VAT</th>
              <th className="w-48 px-2 py-2">Income account</th>
              <th className="w-32 px-2 py-2 text-right">Total ৳</th>
              <th className="w-8 px-2 py-2">
                <span className="sr-only">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lines.map((line, i) => {
              const amounts = lineTotal(line);
              return (
                <tr key={line.key}>
                  <td className="px-2 py-2">
                    <input aria-label={`Line ${i + 1} description`} value={line.description} onChange={(e) => update(line.key, { description: e.target.value })} className={field} />
                  </td>
                  <td className="px-2 py-2">
                    <input aria-label={`Line ${i + 1} unit`} value={line.unit} onChange={(e) => update(line.key, { unit: e.target.value })} className={field} />
                  </td>
                  <td className="px-2 py-2">
                    <input aria-label={`Line ${i + 1} quantity`} inputMode="decimal" value={line.quantity} onChange={(e) => update(line.key, { quantity: e.target.value })} className={`${field} text-right`} />
                  </td>
                  <td className="px-2 py-2">
                    <input aria-label={`Line ${i + 1} unit price`} inputMode="decimal" value={line.unitPrice} onChange={(e) => update(line.key, { unitPrice: e.target.value })} className={`${field} text-right`} />
                  </td>
                  <td className="px-2 py-2">
                    <input aria-label={`Line ${i + 1} discount`} inputMode="decimal" value={line.discount} onChange={(e) => update(line.key, { discount: e.target.value })} className={`${field} text-right`} />
                  </td>
                  <td className="px-2 py-2">
                    <select aria-label={`Line ${i + 1} VAT`} value={line.vatRateId} onChange={(e) => update(line.key, { vatRateId: e.target.value })} className={field}>
                      <option value="">No VAT</option>
                      {options.vatRates.map((rate) => (
                        <option key={rate.id} value={rate.id}>
                          {rate.label} ({Number(rate.rate)}%)
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-2">
                    <select aria-label={`Line ${i + 1} income account`} value={line.incomeAccountId} onChange={(e) => update(line.key, { incomeAccountId: e.target.value })} className={field}>
                      {options.incomeAccounts.map((account) => (
                        <option key={account.id} value={account.id}>
                          {account.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {amounts ? formatTaka(amounts.total, { symbol: false }) : <span className="text-red-700">Check</span>}
                  </td>
                  <td className="px-2 py-2 text-center">
                    <button
                      type="button"
                      aria-label={`Remove line ${i + 1}`}
                      disabled={lines.length <= 1}
                      onClick={() => setLines((current) => current.filter((l) => l.key !== line.key))}
                      className="text-slate-400 hover:text-red-600 disabled:opacity-30"
                    >
                      ×
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <div className="border-t border-slate-200 px-3 py-2">
          <button
            type="button"
            onClick={() => {
              setLines((current) => [...current, blankLine(nextKey)]);
              setNextKey((key) => key + 1);
            }}
            className="text-sm text-brand-700 underline"
          >
            + Add line
          </button>
        </div>
      </section>

      {totals && (
        <dl className="ml-auto grid max-w-sm grid-cols-2 gap-y-1 rounded-lg border border-slate-200 bg-white p-4 text-sm tabular-nums">
          <dt className="text-slate-500">Value</dt>
          <dd className="text-right">{formatTaka(totals.subtotal)}</dd>
          <dt className="text-slate-500">Discount</dt>
          <dd className="text-right">{formatTaka(totals.discountTotal)}</dd>
          <dt className="text-slate-500">VAT</dt>
          <dd className="text-right">{formatTaka(totals.vatTotal)}</dd>
          <dt className="font-semibold">Total</dt>
          <dd className="text-right font-semibold">{formatTaka(totals.total)}</dd>
          {Number(totals.retention) > 0 && (
            <>
              <dt className="text-slate-500">Retention held</dt>
              <dd className="text-right">{formatTaka(totals.retention)}</dd>
              <dt className="text-slate-500">Due now</dt>
              <dd className="text-right">{formatTaka(totals.receivable)}</dd>
            </>
          )}
        </dl>
      )}

      {state?.error && (
        <p role="alert" className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
      >
        {pending ? "Saving…" : "Save draft invoice"}
      </button>
    </form>
  );
}
