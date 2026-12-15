"use client";

import { useActionState, useState } from "react";
import { formatTaka, fromPaisa, toPaisa } from "@/lib/money";
import { foreignSettlement, suggestWithholding } from "@/lib/withholding";
import { paySupplierAction } from "./actions";

export type PayableBillRow = {
  id: string;
  number: string;
  supplierInvoiceNo: string;
  date: string;
  dueDate: string;
  fxRate: string;
  bdtLeft: string;
  foreignLeft: string | null;
};

const field =
  "block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600";
const label = "text-sm font-medium text-slate-700";

function paisa(value: string): bigint {
  try {
    return toPaisa(value.trim() === "" ? "0" : value);
  } catch {
    return 0n;
  }
}

export function PaymentForm({
  supplierId,
  currency,
  rates,
  bills,
  paidFromAccounts,
  advanceAccounts,
  today,
}: {
  supplierId: string;
  currency: string;
  rates: { vds: string | null; tds: string | null };
  bills: PayableBillRow[];
  paidFromAccounts: { id: string; label: string }[];
  advanceAccounts: { id: string; label: string }[];
  today: string;
}) {
  const [state, formAction, pending] = useActionState(paySupplierAction, undefined);
  const foreign = currency !== "BDT";
  const [header, setHeader] = useState({
    date: today,
    paidFromAccountId: paidFromAccounts[0]?.id ?? "",
    fxRate: "",
    reference: "",
    narration: "",
    advance: "",
    advanceAccountId: advanceAccounts[0]?.id ?? "",
    charges: "",
    chequeNo: "",
    chequeBank: "",
    chequeDate: "",
  });
  const [rows, setRows] = useState(bills.map((bill) => ({ billId: bill.id, amount: "", vds: "", tds: "" })));
  const isSetOff = advanceAccounts.some((a) => a.id === header.paidFromAccountId);

  const setAmount = (i: number, value: string) =>
    setRows((current) =>
      current.map((row, j) => {
        if (j !== i) return row;
        if (foreign || paisa(value) === 0n) return { ...row, amount: value, vds: "", tds: "" };
        const suggested = suggestWithholding(value, rates.vds, rates.tds);
        return { ...row, amount: value, vds: rates.vds ? suggested.vds : "", tds: rates.tds ? suggested.tds : "" };
      }),
    );
  const update = (i: number, change: Partial<(typeof rows)[number]>) =>
    setRows((current) => current.map((row, j) => (j === i ? { ...row, ...change } : row)));

  // What leaves the account, in BDT.
  let paid = 0n;
  let difference = 0n;
  let withheld = 0n;
  rows.forEach((row, i) => {
    const value = paisa(row.amount);
    if (value === 0n) return;
    if (foreign) {
      if (!(Number(header.fxRate) > 0)) return;
      try {
        const fx = foreignSettlement({
          foreignAmount: fromPaisa(value),
          foreignLeft: bills[i].foreignLeft ?? "0",
          bdtLeft: bills[i].bdtLeft,
          billRate: bills[i].fxRate,
          paymentRate: header.fxRate,
        });
        paid += toPaisa(fx.paid);
        difference += toPaisa(fx.difference);
      } catch {
        // an unreadable rate shows no total yet
      }
    } else {
      const tax = paisa(row.vds) + paisa(row.tds);
      withheld += tax;
      paid += value - tax;
    }
  });
  paid += isSetOff ? 0n : paisa(header.advance) + paisa(header.charges);

  const payload = JSON.stringify({
    supplierId,
    ...header,
    advance: isSetOff ? "" : header.advance,
    charges: isSetOff ? "" : header.charges,
    allocations: rows,
  });

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="payload" value={payload} />

      <section className="grid gap-4 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-4">
        <label className={label}>
          Date paid
          <input type="date" required value={header.date} onChange={(e) => setHeader({ ...header, date: e.target.value })} className={`mt-1 ${field}`} />
        </label>
        <label className={label}>
          Paid from
          <select value={header.paidFromAccountId} onChange={(e) => setHeader({ ...header, paidFromAccountId: e.target.value })} className={`mt-1 ${field}`}>
            <optgroup label="Money">
              {paidFromAccounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Set off an advance already paid">
              {advanceAccounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.label}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        {foreign && (
          <label className={label}>
            Exchange rate <span className="font-normal text-slate-500">(৳ per {currency} today)</span>
            <input inputMode="decimal" value={header.fxRate} onChange={(e) => setHeader({ ...header, fxRate: e.target.value })} className={`mt-1 ${field} text-right`} />
          </label>
        )}
        {!isSetOff && (
          <label className={label}>
            Bank / TT charge (৳) <span className="font-normal text-slate-500">(optional)</span>
            <input inputMode="decimal" value={header.charges} onChange={(e) => setHeader({ ...header, charges: e.target.value })} className={`mt-1 ${field} text-right`} />
          </label>
        )}
        <label className={label}>
          Cheque / transfer / LC ref.
          <input value={header.reference} onChange={(e) => setHeader({ ...header, reference: e.target.value })} className={`mt-1 ${field}`} />
        </label>
        <label className={label}>
          Cheque no. <span className="font-normal text-slate-500">(if paid by cheque)</span>
          <input value={header.chequeNo} onChange={(e) => setHeader({ ...header, chequeNo: e.target.value })} className={`mt-1 ${field}`} />
        </label>
        {header.chequeNo.trim() && (
          <>
            <label className={label}>
              Cheque bank
              <input value={header.chequeBank} onChange={(e) => setHeader({ ...header, chequeBank: e.target.value })} placeholder="Our bank, if different" className={`mt-1 ${field}`} />
            </label>
            <label className={label}>
              Date on cheque <span className="font-normal text-slate-500">(post-dated?)</span>
              <input type="date" value={header.chequeDate} onChange={(e) => setHeader({ ...header, chequeDate: e.target.value })} className={`mt-1 ${field}`} />
            </label>
          </>
        )}
        <label className={`${label} sm:col-span-2 lg:col-span-4`}>
          Narration <span className="font-normal text-slate-500">(optional)</span>
          <input value={header.narration} onChange={(e) => setHeader({ ...header, narration: e.target.value })} className={`mt-1 ${field}`} />
        </label>
      </section>

      {bills.length > 0 ? (
        <section className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <h2 className="border-b border-slate-200 px-4 py-2 text-sm font-semibold">Bills this payment settles</h2>
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2">Bill</th>
                <th className="px-3 py-2">Due</th>
                <th className="px-3 py-2 text-right">Left to pay {foreign ? currency : "৳"}</th>
                <th className="w-40 px-3 py-2 text-right">Settles {foreign ? currency : "৳"}</th>
                {!foreign && <th className="w-32 px-3 py-2 text-right">VDS ৳{rates.vds ? ` (${Number(rates.vds)}%)` : ""}</th>}
                {!foreign && <th className="w-32 px-3 py-2 text-right">TDS ৳{rates.tds ? ` (${Number(rates.tds)}%)` : ""}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bills.map((bill, i) => {
                const left = foreign ? (bill.foreignLeft ?? "0") : bill.bdtLeft;
                return (
                  <tr key={bill.id}>
                    <td className="px-3 py-2">
                      <span className="font-medium">{bill.number}</span> <span className="text-slate-500">{bill.date}</span>
                      {bill.supplierInvoiceNo && <span className="block text-xs text-slate-500">Their invoice {bill.supplierInvoiceNo}</span>}
                    </td>
                    <td className="px-3 py-2 tabular-nums">{bill.dueDate}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatTaka(left, { symbol: false })}</td>
                    <td className="px-3 py-2">
                      <div className="flex gap-1">
                        <input aria-label={`${bill.number} amount settled`} inputMode="decimal" value={rows[i].amount} onChange={(e) => setAmount(i, e.target.value)} className={`${field} text-right`} />
                        <button type="button" title="Pay in full" onClick={() => setAmount(i, left)} className="text-xs text-brand-700">
                          Full
                        </button>
                      </div>
                    </td>
                    {!foreign && (
                      <td className="px-3 py-2">
                        <input aria-label={`${bill.number} VDS`} inputMode="decimal" value={rows[i].vds} onChange={(e) => update(i, { vds: e.target.value })} className={`${field} text-right`} />
                      </td>
                    )}
                    {!foreign && (
                      <td className="px-3 py-2">
                        <input aria-label={`${bill.number} TDS`} inputMode="decimal" value={rows[i].tds} onChange={(e) => update(i, { tds: e.target.value })} className={`${field} text-right`} />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!foreign && (
            <p className="border-t border-slate-200 px-4 py-2 text-xs text-slate-500">
              VDS and TDS are worked out from the supplier&apos;s rates (VDS: the VAT inside the amount; TDS: on the value
              before VAT). Change them if the consultant says otherwise.
            </p>
          )}
        </section>
      ) : (
        <p className="rounded-lg border border-slate-200 bg-white px-5 py-4 text-sm text-slate-600">
          No open bills. You can still pay an advance below.
        </p>
      )}

      {!isSetOff && (
        <section className="grid gap-4 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-4">
          <label className={label}>
            Paid in advance (৳)
            <input inputMode="decimal" value={header.advance} onChange={(e) => setHeader({ ...header, advance: e.target.value })} className={`mt-1 ${field} text-right`} />
          </label>
          <label className={label}>
            Kept as
            <select value={header.advanceAccountId} onChange={(e) => setHeader({ ...header, advanceAccountId: e.target.value })} className={`mt-1 ${field}`}>
              {advanceAccounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.label}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs text-slate-500 sm:col-span-2 sm:self-end">
            For a TT advance or LC margin paid before the bill. Set it off against the bill later by paying &ldquo;from&rdquo; the advance.
          </p>
        </section>
      )}

      <dl className="ml-auto grid max-w-sm grid-cols-2 gap-y-1 rounded-lg border border-slate-200 bg-white p-4 text-sm tabular-nums">
        {!foreign && (
          <>
            <dt className="text-slate-500">Tax withheld</dt>
            <dd className="text-right">{formatTaka(fromPaisa(withheld))}</dd>
          </>
        )}
        {foreign && difference !== 0n && (
          <>
            <dt className="text-slate-500">{difference > 0n ? "Exchange loss" : "Exchange gain"}</dt>
            <dd className="text-right">{formatTaka(fromPaisa(difference > 0n ? difference : -difference))}</dd>
          </>
        )}
        <dt className="font-semibold">{isSetOff ? "Advance used" : "Money paid"}</dt>
        <dd className="text-right font-semibold">{formatTaka(fromPaisa(paid))}</dd>
      </dl>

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
        {pending ? "Saving…" : isSetOff ? "Set off advance" : "Record payment"}
      </button>
      <p className="text-xs text-slate-500">
        Payments above the approval limit are sent to an Admin to approve; the rest are posted straight away.
      </p>
    </form>
  );
}
