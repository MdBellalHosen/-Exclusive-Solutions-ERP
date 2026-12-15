"use client";

import { useActionState, useState } from "react";
import { billAmounts } from "@/lib/bill-math";
import { isImportTax, LANDED_COST_TYPES } from "@/lib/landed-cost";
import type { BillFormLine, BillFormValues } from "@/lib/bill-form";
import { formatTaka } from "@/lib/money";
import { saveBillAction } from "./actions";
import type { BillFormOptions } from "./form-data";

type Line = BillFormLine & { key: number };

const field =
  "block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600";
const label = "text-sm font-medium text-slate-700";
const hint = "font-normal text-slate-500";

const COST_TYPE_LABELS: Record<string, string> = {
  FREIGHT: "Freight",
  INSURANCE: "Insurance",
  CUSTOMS_DUTY: "Customs duty (CD)",
  REGULATORY_DUTY: "Regulatory duty (RD)",
  SUPPLEMENTARY_DUTY: "Supplementary duty (SD)",
  IMPORT_VAT: "Import VAT (claimed)",
  ADVANCE_TAX: "Advance tax AT (claimed)",
  ADVANCE_INCOME_TAX: "Advance income tax AIT (claimed)",
  CF_AGENT: "C&F agent commission",
  PORT_CHARGES: "Port and shipping charges",
  BANK_CHARGES: "LC and bank charges",
  OTHER: "Other import cost",
};

export function BillForm({
  options,
  today,
  billId,
  initial,
}: {
  options: BillFormOptions;
  today: string;
  billId?: string;
  initial?: BillFormValues;
}) {
  const [state, formAction, pending] = useActionState(saveBillAction, undefined);
  const accountByCode = (code: string) => options.accounts.find((a) => a.code === code)?.id;
  const defaultAccount = accountByCode("5100") ?? options.accounts[0]?.id ?? "";
  const importCostAccount = accountByCode("5200") ?? defaultAccount;
  const blankLine = (key: number, landed = false): Line => ({
    key,
    description: "",
    quantity: "1",
    unitPrice: "",
    vatRateId: "",
    accountId: landed ? importCostAccount : defaultAccount,
    projectId: "",
    costType: landed ? "FREIGHT" : "",
  });

  const [header, setHeader] = useState({
    supplierId: initial?.supplierId ?? "",
    supplierInvoiceNo: initial?.supplierInvoiceNo ?? "",
    projectId: initial?.projectId ?? "",
    date: initial?.date ?? today,
    dueDate: initial?.dueDate ?? "",
    fxRate: initial?.fxRate ?? "",
    importBillId: initial?.importBillId ?? "",
    notes: initial?.notes ?? "",
  });
  const landed = Boolean(header.importBillId);
  const [lines, setLines] = useState<Line[]>(() =>
    initial?.lines.length ? initial.lines.map((line, i) => ({ ...line, key: i })) : [blankLine(0, Boolean(initial?.importBillId))],
  );
  const [nextKey, setNextKey] = useState(lines.length);

  const supplier = options.suppliers.find((s) => s.id === header.supplierId);
  const currency = supplier?.currency ?? "BDT";
  const foreign = currency !== "BDT";
  const claimable = Boolean(supplier && !supplier.isForeign && supplier.hasBin && header.supplierInvoiceNo.trim());
  const rateOf = (id: string) => options.vatRates.find((rate) => rate.id === id)?.rate ?? null;

  let totals = null;
  try {
    totals = billAmounts(
      lines.map((line) => ({
        quantity: line.quantity || "0",
        unitPrice: line.unitPrice || "0",
        vatRate: foreign || (landed && isImportTax(line.costType)) ? null : rateOf(line.vatRateId),
      })),
      currency,
      foreign ? header.fxRate : null,
    );
  } catch {
    totals = null;
  }

  const update = (key: number, change: Partial<BillFormLine>) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...change } : line)));

  const payload = JSON.stringify({
    ...header,
    fxRate: foreign ? header.fxRate : "",
    lines: lines.map((line) => ({
      description: line.description,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      vatRateId: foreign || (landed && isImportTax(line.costType)) ? "" : line.vatRateId,
      accountId: line.accountId,
      projectId: line.projectId,
      costType: landed ? line.costType : "",
    })),
  });

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="payload" value={payload} />
      {billId && <input type="hidden" name="billId" value={billId} />}

      <section className="grid gap-4 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-4">
        <label className={`${label} sm:col-span-2`}>
          Supplier
          <select
            required
            value={header.supplierId}
            onChange={(e) => setHeader({ ...header, supplierId: e.target.value })}
            className={`mt-1 ${field}`}
          >
            <option value="">Choose a supplier</option>
            {options.suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          {foreign ? "Supplier's invoice no." : "Supplier's Mushak 6.3 no."}
          <input
            value={header.supplierInvoiceNo}
            onChange={(e) => setHeader({ ...header, supplierInvoiceNo: e.target.value })}
            className={`mt-1 ${field}`}
          />
        </label>
        <label className={label}>
          Project <span className={hint}>(optional)</span>
          <select value={header.projectId} onChange={(e) => setHeader({ ...header, projectId: e.target.value })} className={`mt-1 ${field}`}>
            <option value="">General expense</option>
            {options.projects.map((project) => (
              <option key={project.id} value={project.id}>
                {project.label}
              </option>
            ))}
          </select>
        </label>
        <label className={label}>
          Bill date
          <input type="date" required value={header.date} onChange={(e) => setHeader({ ...header, date: e.target.value })} className={`mt-1 ${field}`} />
        </label>
        <label className={label}>
          Due date
          <input type="date" value={header.dueDate} onChange={(e) => setHeader({ ...header, dueDate: e.target.value })} className={`mt-1 ${field}`} />
        </label>
        {foreign && (
          <label className={label}>
            Exchange rate <span className={hint}>(৳ per {currency})</span>
            <input
              required
              inputMode="decimal"
              value={header.fxRate}
              onChange={(e) => setHeader({ ...header, fxRate: e.target.value })}
              className={`mt-1 ${field} text-right`}
            />
          </label>
        )}
        <label className={label}>
          Notes
          <input value={header.notes} onChange={(e) => setHeader({ ...header, notes: e.target.value })} className={`mt-1 ${field}`} />
        </label>
        {options.imports.length > 0 && !foreign && (
          <label className={`${label} sm:col-span-2`}>
            Landed cost for import <span className={hint}>(freight, duty, C&amp;F…)</span>
            <select
              value={header.importBillId}
              onChange={(e) => {
                const chosen = options.imports.find((bill) => bill.id === e.target.value);
                setHeader({ ...header, importBillId: e.target.value, projectId: header.projectId || chosen?.projectId || "" });
                if (e.target.value) {
                  setLines((current) =>
                    current.map((line) => (line.costType ? line : { ...line, costType: "FREIGHT", accountId: importCostAccount })),
                  );
                }
              }}
              className={`mt-1 ${field}`}
            >
              <option value="">Not a landed-cost bill</option>
              {options.imports.map((bill) => (
                <option key={bill.id} value={bill.id}>
                  {bill.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {supplier && !foreign && (
          <p className={`text-xs sm:col-span-2 lg:col-span-4 ${claimable ? "text-green-700" : "text-amber-800"}`}>
            {claimable
              ? "Input VAT will be claimed: the supplier has a BIN and you entered their Mushak 6.3 number."
              : "Input VAT cannot be claimed without the supplier's BIN and Mushak 6.3 number, so any VAT is added to the cost."}
          </p>
        )}
      </section>

      <section className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full min-w-[1100px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              {landed && <th className="w-52 px-2 py-2">Cost</th>}
              <th className="px-2 py-2">Description</th>
              <th className="w-24 px-2 py-2 text-right">Qty</th>
              <th className="w-32 px-2 py-2 text-right">Unit price {foreign ? currency : "৳"}</th>
              {!foreign && <th className="w-40 px-2 py-2">VAT</th>}
              <th className="w-56 px-2 py-2">Account</th>
              <th className="w-44 px-2 py-2">Project</th>
              <th className="w-32 px-2 py-2 text-right">Total {foreign ? currency : "৳"}</th>
              <th className="w-8 px-2 py-2">
                <span className="sr-only">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lines.map((line, i) => {
              const amounts = totals?.lines[i];
              return (
                <tr key={line.key}>
                  {landed && (
                    <td className="px-2 py-2">
                      <select
                        aria-label={`Line ${i + 1} cost`}
                        value={line.costType}
                        onChange={(e) => update(line.key, { costType: e.target.value })}
                        className={field}
                      >
                        {LANDED_COST_TYPES.map((type) => (
                          <option key={type} value={type}>
                            {COST_TYPE_LABELS[type]}
                          </option>
                        ))}
                      </select>
                    </td>
                  )}
                  <td className="px-2 py-2">
                    <input aria-label={`Line ${i + 1} description`} value={line.description} onChange={(e) => update(line.key, { description: e.target.value })} className={field} />
                  </td>
                  <td className="px-2 py-2">
                    <input aria-label={`Line ${i + 1} quantity`} inputMode="decimal" value={line.quantity} onChange={(e) => update(line.key, { quantity: e.target.value })} className={`${field} text-right`} />
                  </td>
                  <td className="px-2 py-2">
                    <input aria-label={`Line ${i + 1} unit price`} inputMode="decimal" value={line.unitPrice} onChange={(e) => update(line.key, { unitPrice: e.target.value })} className={`${field} text-right`} />
                  </td>
                  {!foreign && landed && isImportTax(line.costType) && (
                    <td className="px-2 py-2 text-xs text-slate-500">None</td>
                  )}
                  {!foreign && !(landed && isImportTax(line.costType)) && (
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
                  )}
                  <td className="px-2 py-2">
                    {landed && isImportTax(line.costType) ? (
                      <span className="text-xs text-slate-600">
                        {line.costType === "ADVANCE_INCOME_TAX" ? "1440 Advance income tax paid" : "1410 Input VAT"}
                      </span>
                    ) : (
                      <select aria-label={`Line ${i + 1} account`} value={line.accountId} onChange={(e) => update(line.key, { accountId: e.target.value })} className={field}>
                        {options.accounts.map((account) => (
                          <option key={account.id} value={account.id}>
                            {account.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td className="px-2 py-2">
                    <select aria-label={`Line ${i + 1} project`} value={line.projectId} onChange={(e) => update(line.key, { projectId: e.target.value })} className={field}>
                      <option value="">{header.projectId ? "Bill's project" : "None"}</option>
                      {options.projects.map((project) => (
                        <option key={project.id} value={project.id}>
                          {project.label}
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
              setLines((current) => [...current, blankLine(nextKey, landed)]);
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
          {foreign && (
            <>
              <dt className="text-slate-500">Total in {currency}</dt>
              <dd className="text-right">{formatTaka(totals.foreignTotal ?? "0", { symbol: false })}</dd>
            </>
          )}
          <dt className="text-slate-500">Value</dt>
          <dd className="text-right">{formatTaka(totals.subtotal)}</dd>
          {!foreign && (
            <>
              <dt className="text-slate-500">VAT</dt>
              <dd className="text-right">{formatTaka(totals.vatTotal)}</dd>
            </>
          )}
          <dt className="font-semibold">Payable</dt>
          <dd className="text-right font-semibold">{formatTaka(totals.total)}</dd>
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
        {pending ? "Saving…" : "Save draft bill"}
      </button>
    </form>
  );
}
