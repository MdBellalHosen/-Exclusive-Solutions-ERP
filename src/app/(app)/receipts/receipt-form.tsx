"use client";

import { useActionState, useState } from "react";
import type { ReceiptFormAllocation } from "@/lib/receipt-form";
import { formatTaka, fromPaisa, toPaisa } from "@/lib/money";
import { recordReceiptAction } from "./actions";

export type OpenInvoiceRow = {
  id: string;
  number: string;
  date: string;
  dueDate: string;
  outstanding: string;
  /** Retention held on the invoice that is still to collect. */
  retentionOpen: string;
};

const field =
  "block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600";

function paisa(value: string): bigint {
  try {
    return toPaisa(value.trim() === "" ? "0" : value);
  } catch {
    return 0n;
  }
}

export function ReceiptForm({
  customerId,
  withholds,
  invoices,
  depositAccounts,
  today,
}: {
  customerId: string;
  withholds: { vat: boolean; incomeTax: boolean };
  invoices: OpenInvoiceRow[];
  depositAccounts: { id: string; label: string }[];
  today: string;
}) {
  const [state, formAction, pending] = useActionState(recordReceiptAction, undefined);
  const [header, setHeader] = useState({
    date: today,
    depositAccountId: depositAccounts[0]?.id ?? "",
    amountReceived: "",
    charges: "",
    reference: "",
    narration: "",
    chequeNo: "",
    chequeBank: "",
    chequeDate: "",
  });
  const [rows, setRows] = useState<ReceiptFormAllocation[]>(
    invoices.map((invoice) => ({ invoiceId: invoice.id, amount: "", retention: "", vds: "", ait: "", certificateNo: "" })),
  );
  const showTax = withholds.vat || withholds.incomeTax;
  const showRetention = invoices.some((invoice) => paisa(invoice.retentionOpen) > 0n);

  const settled = rows.reduce((sum, row) => sum + paisa(row.amount) + paisa(row.retention), 0n);
  const tax = rows.reduce((sum, row) => sum + paisa(row.vds) + paisa(row.ait), 0n);
  const advance = paisa(header.amountReceived) + tax - settled;

  const update = (invoiceId: string, change: Partial<ReceiptFormAllocation>) =>
    setRows((current) => current.map((row) => (row.invoiceId === invoiceId ? { ...row, ...change } : row)));

  /** Spreads the money received, after any retention collected, over the oldest invoices first. */
  function fillOldestFirst() {
    let left = paisa(header.amountReceived) - rows.reduce((sum, row) => sum + paisa(row.retention), 0n);
    setRows((current) =>
      current.map((row, i) => {
        const open = paisa(invoices[i].outstanding);
        const taxHere = paisa(row.vds) + paisa(row.ait);
        const fromMoney = left < open - taxHere ? left : open - taxHere;
        left -= fromMoney > 0n ? fromMoney : 0n;
        const amount = (fromMoney > 0n ? fromMoney : 0n) + taxHere;
        return { ...row, amount: amount > 0n ? fromPaisa(amount) : "" };
      }),
    );
  }

  const payload = JSON.stringify({ customerId, ...header, allocations: rows });

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="payload" value={payload} />

      <section className="grid gap-4 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm font-medium text-slate-700">
          Date received
          <input type="date" required value={header.date} onChange={(e) => setHeader({ ...header, date: e.target.value })} className={`mt-1 ${field}`} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Received into
          <select required value={header.depositAccountId} onChange={(e) => setHeader({ ...header, depositAccountId: e.target.value })} className={`mt-1 ${field}`}>
            {depositAccounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">
          Money the customer paid (৳)
          <input
            required
            inputMode="decimal"
            value={header.amountReceived}
            onChange={(e) => setHeader({ ...header, amountReceived: e.target.value })}
            className={`mt-1 ${field} text-right`}
          />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Bank / wallet charge (৳) <span className="font-normal text-slate-500">(taken out, optional)</span>
          <input
            inputMode="decimal"
            value={header.charges}
            onChange={(e) => setHeader({ ...header, charges: e.target.value })}
            className={`mt-1 ${field} text-right`}
          />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Cheque / transfer ref.
          <input value={header.reference} onChange={(e) => setHeader({ ...header, reference: e.target.value })} className={`mt-1 ${field}`} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Cheque no. <span className="font-normal text-slate-500">(if paid by cheque)</span>
          <input value={header.chequeNo} onChange={(e) => setHeader({ ...header, chequeNo: e.target.value })} className={`mt-1 ${field}`} />
        </label>
        {header.chequeNo.trim() && (
          <>
            <label className="text-sm font-medium text-slate-700">
              Cheque bank
              <input value={header.chequeBank} onChange={(e) => setHeader({ ...header, chequeBank: e.target.value })} placeholder="e.g. Dutch-Bangla Bank" className={`mt-1 ${field}`} />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Date on cheque <span className="font-normal text-slate-500">(post-dated?)</span>
              <input type="date" value={header.chequeDate} onChange={(e) => setHeader({ ...header, chequeDate: e.target.value })} className={`mt-1 ${field}`} />
            </label>
          </>
        )}
        <label className="text-sm font-medium text-slate-700 sm:col-span-2 lg:col-span-4">
          Narration <span className="font-normal text-slate-500">(optional)</span>
          <input value={header.narration} onChange={(e) => setHeader({ ...header, narration: e.target.value })} className={`mt-1 ${field}`} />
        </label>
      </section>

      {invoices.length > 0 ? (
        <section className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2">
            <h2 className="text-sm font-semibold">Invoices this receipt settles</h2>
            <button type="button" onClick={fillOldestFirst} className="text-sm text-brand-700 underline">
              Fill oldest first
            </button>
          </div>
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">Invoice</th>
                <th className="px-3 py-2">Due</th>
                <th className="px-3 py-2 text-right">Open ৳</th>
                <th className="w-36 px-3 py-2 text-right">Settles ৳</th>
                {showRetention && <th className="w-40 px-3 py-2 text-right">Retention ৳</th>}
                {showTax && <th className="w-32 px-3 py-2 text-right">VDS withheld ৳</th>}
                {showTax && <th className="w-32 px-3 py-2 text-right">AIT withheld ৳</th>}
                {showTax && <th className="w-40 px-3 py-2">Certificate no.</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoices.map((invoice, i) => {
                const row = rows[i];
                return (
                  <tr key={invoice.id}>
                    <td className="px-3 py-2">
                      <span className="font-medium">{invoice.number}</span>{" "}
                      <span className="text-slate-500">{invoice.date}</span>
                    </td>
                    <td className="px-3 py-2 tabular-nums">{invoice.dueDate}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatTaka(invoice.outstanding, { symbol: false })}</td>
                    <td className="px-3 py-2">
                      <div className="flex gap-1">
                        <input aria-label={`${invoice.number} amount settled`} inputMode="decimal" value={row.amount} onChange={(e) => update(invoice.id, { amount: e.target.value })} className={`${field} text-right`} />
                        <button type="button" title="Settle in full" onClick={() => update(invoice.id, { amount: invoice.outstanding })} className="text-xs text-brand-700">
                          Full
                        </button>
                      </div>
                    </td>
                    {showRetention && (
                      <td className="px-3 py-2">
                        {paisa(invoice.retentionOpen) > 0n ? (
                          <div className="flex items-center gap-1">
                            <input
                              aria-label={`${invoice.number} retention collected`}
                              inputMode="decimal"
                              value={row.retention}
                              placeholder={formatTaka(invoice.retentionOpen, { symbol: false })}
                              onChange={(e) => update(invoice.id, { retention: e.target.value })}
                              className={`${field} text-right`}
                            />
                            <button type="button" title="Collect all retention" onClick={() => update(invoice.id, { retention: invoice.retentionOpen })} className="text-xs text-brand-700">
                              All
                            </button>
                          </div>
                        ) : null}
                      </td>
                    )}
                    {showTax && (
                      <td className="px-3 py-2">
                        <input aria-label={`${invoice.number} VDS`} inputMode="decimal" value={row.vds} onChange={(e) => update(invoice.id, { vds: e.target.value })} className={`${field} text-right`} disabled={!withholds.vat} />
                      </td>
                    )}
                    {showTax && (
                      <td className="px-3 py-2">
                        <input aria-label={`${invoice.number} AIT`} inputMode="decimal" value={row.ait} onChange={(e) => update(invoice.id, { ait: e.target.value })} className={`${field} text-right`} disabled={!withholds.incomeTax} />
                      </td>
                    )}
                    {showTax && (
                      <td className="px-3 py-2">
                        <input aria-label={`${invoice.number} certificate`} value={row.certificateNo} onChange={(e) => update(invoice.id, { certificateNo: e.target.value })} className={field} />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ) : (
        <p className="rounded-lg border border-slate-200 bg-white px-5 py-4 text-sm text-slate-600">
          This customer has no open invoices. The whole amount will be kept as an advance for later invoices.
        </p>
      )}

      <dl className="ml-auto grid max-w-sm grid-cols-2 gap-y-1 rounded-lg border border-slate-200 bg-white p-4 text-sm tabular-nums">
        <dt className="text-slate-500">Money received</dt>
        <dd className="text-right">{formatTaka(fromPaisa(paisa(header.amountReceived)))}</dd>
        <dt className="text-slate-500">Tax withheld</dt>
        <dd className="text-right">{formatTaka(fromPaisa(tax))}</dd>
        <dt className="text-slate-500">Invoices settled</dt>
        <dd className="text-right">{formatTaka(fromPaisa(settled))}</dd>
        <dt className="font-semibold">{advance < 0n ? "Short by" : "Kept as advance"}</dt>
        <dd className={`text-right font-semibold ${advance < 0n ? "text-red-700" : ""}`}>
          {formatTaka(fromPaisa(advance < 0n ? -advance : advance))}
        </dd>
      </dl>

      {state?.error && (
        <p role="alert" className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending || advance < 0n || paisa(header.amountReceived) === 0n}
        className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
      >
        {pending ? "Posting…" : "Post receipt"}
      </button>
    </form>
  );
}
