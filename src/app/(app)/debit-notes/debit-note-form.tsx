"use client";

import { useActionState, useState } from "react";
import { formatTaka } from "@/lib/money";
import { saveDebitNoteAction } from "./actions";

export type DebitableRow = {
  billLineId: string;
  lineNo: number;
  description: string;
  quantityLeft: string;
  netLeft: string;
  vatRate: string | null;
};

export type DebitNoteValues = {
  date: string;
  direction: "DECREASE" | "INCREASE";
  reason: string;
  supplierDocNo: string;
  lines: { billLineId: string; quantity: string; amount: string }[];
};

const field =
  "block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600";
const label = "text-sm font-medium text-slate-700";

export function DebitNoteForm({
  billId,
  debitNoteId,
  rows,
  initial,
}: {
  billId: string;
  debitNoteId?: string;
  rows: DebitableRow[];
  initial: DebitNoteValues;
}) {
  const [state, formAction, pending] = useActionState(saveDebitNoteAction, undefined);
  const [header, setHeader] = useState({
    date: initial.date,
    direction: initial.direction,
    reason: initial.reason,
    supplierDocNo: initial.supplierDocNo,
  });
  const [lines, setLines] = useState(
    rows.map((row) => {
      const saved = initial.lines.find((line) => line.billLineId === row.billLineId);
      return { billLineId: row.billLineId, quantity: saved?.quantity ?? "", amount: saved?.amount ?? "" };
    }),
  );
  const update = (i: number, change: Partial<(typeof lines)[number]>) =>
    setLines(lines.map((line, j) => (j === i ? { ...line, ...change } : line)));
  const decrease = header.direction === "DECREASE";

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="payload" value={JSON.stringify({ billId, ...header, lines })} />
      {debitNoteId && <input type="hidden" name="debitNoteId" value={debitNoteId} />}

      <fieldset className="flex flex-wrap gap-6 rounded-lg border border-slate-200 bg-white p-5 text-sm">
        <legend className="px-1 font-medium text-slate-700">What changed</legend>
        <label className="flex items-start gap-2">
          <input type="radio" name="direction" checked={decrease} onChange={() => setHeader({ ...header, direction: "DECREASE" })} />
          <span>
            <span className="font-medium">We owe less</span>
            <span className="block text-slate-500">Goods returned or the price cut. The supplier confirms it with a Mushak 6.7 credit note.</span>
          </span>
        </label>
        <label className="flex items-start gap-2">
          <input type="radio" name="direction" checked={!decrease} onChange={() => setHeader({ ...header, direction: "INCREASE" })} />
          <span>
            <span className="font-medium">We owe more</span>
            <span className="block text-slate-500">The supplier raised the price with a Mushak 6.8 debit note.</span>
          </span>
        </label>
      </fieldset>

      <section className="grid gap-4 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-4">
        <label className={label}>
          Date
          <input type="date" required value={header.date} onChange={(e) => setHeader({ ...header, date: e.target.value })} className={`mt-1 ${field}`} />
        </label>
        <label className={label}>
          Supplier&apos;s {decrease ? "Mushak 6.7" : "Mushak 6.8"} no.
          <input value={header.supplierDocNo} onChange={(e) => setHeader({ ...header, supplierDocNo: e.target.value })} className={`mt-1 ${field}`} />
        </label>
        <label className={`${label} sm:col-span-2`}>
          Reason
          <input
            required
            value={header.reason}
            onChange={(e) => setHeader({ ...header, reason: e.target.value })}
            placeholder={decrease ? "e.g. 3 panels returned, cracked glass" : "e.g. cable price raised by the mill"}
            className={`mt-1 ${field}`}
          />
        </label>
      </section>

      <section className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">Bill line</th>
              {decrease && <th className="px-3 py-2 text-right">Qty left</th>}
              {decrease && <th className="px-3 py-2 text-right">Value left ৳</th>}
              <th className="px-3 py-2 text-right">VAT</th>
              <th className="w-32 px-3 py-2 text-right">{decrease ? "Qty returned" : "Qty (optional)"}</th>
              <th className="w-44 px-3 py-2 text-right">{decrease ? "Value reduced ৳" : "Value added ৳"}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row, i) => {
              const done = decrease && Number(row.netLeft) <= 0;
              return (
                <tr key={row.billLineId} className={done ? "text-slate-400" : ""}>
                  <td className="px-3 py-2">
                    <span className="text-slate-500">{row.lineNo}.</span> {row.description}
                  </td>
                  {decrease && <td className="px-3 py-2 text-right tabular-nums">{Number(row.quantityLeft)}</td>}
                  {decrease && <td className="px-3 py-2 text-right tabular-nums">{formatTaka(row.netLeft, { symbol: false })}</td>}
                  <td className="px-3 py-2 text-right tabular-nums">{row.vatRate ? `${Number(row.vatRate)}%` : "—"}</td>
                  <td className="px-3 py-2">
                    <input
                      aria-label={`Line ${row.lineNo} quantity`}
                      inputMode="decimal"
                      disabled={done}
                      value={lines[i].quantity}
                      onChange={(e) => update(i, { quantity: e.target.value })}
                      className={`${field} text-right`}
                    />
                  </td>
                  <td className="px-3 py-2">
                    <input
                      aria-label={`Line ${row.lineNo} value`}
                      inputMode="decimal"
                      disabled={done}
                      value={lines[i].amount}
                      placeholder={decrease && lines[i].quantity ? "From quantity" : ""}
                      onChange={(e) => update(i, { amount: e.target.value })}
                      className={`${field} text-right`}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="border-t border-slate-200 px-4 py-2 text-xs text-slate-500">
          VAT changes at each line&apos;s bill rate. If the bill&apos;s input VAT was claimed, the claim changes too; otherwise
          the VAT stays part of the cost.
        </p>
      </section>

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
        {pending ? "Saving…" : "Save draft"}
      </button>
    </form>
  );
}
