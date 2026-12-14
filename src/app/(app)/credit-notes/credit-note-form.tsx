"use client";

import { useActionState, useState } from "react";
import { CREDIT_NOTE_REASON_LABELS } from "@/lib/labels";
import { formatTaka } from "@/lib/money";
import { saveCreditNoteAction } from "./actions";

/** An invoice line with what is still left to credit on it. */
export type CreditableRow = {
  invoiceLineId: string;
  lineNo: number;
  description: string;
  unit: string;
  quantityLeft: string;
  netLeft: string;
  vatRate: string | null;
};

export type CreditNoteValues = {
  date: string;
  reason: string;
  reasonDetail: string;
  lines: { invoiceLineId: string; quantity: string; amount: string }[];
};

const field =
  "block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600";

export function CreditNoteForm({
  invoiceId,
  creditNoteId,
  rows,
  initial,
}: {
  invoiceId: string;
  creditNoteId?: string;
  rows: CreditableRow[];
  initial: CreditNoteValues;
}) {
  const [state, formAction, pending] = useActionState(saveCreditNoteAction, undefined);
  const [header, setHeader] = useState({ date: initial.date, reason: initial.reason, reasonDetail: initial.reasonDetail });
  const [lines, setLines] = useState(
    rows.map((row) => {
      const saved = initial.lines.find((line) => line.invoiceLineId === row.invoiceLineId);
      return { invoiceLineId: row.invoiceLineId, quantity: saved?.quantity ?? "", amount: saved?.amount ?? "" };
    }),
  );
  const update = (i: number, change: Partial<(typeof lines)[number]>) =>
    setLines(lines.map((line, j) => (j === i ? { ...line, ...change } : line)));
  const isReturn = header.reason === "RETURN";

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="payload" value={JSON.stringify({ invoiceId, ...header, lines })} />
      {creditNoteId && <input type="hidden" name="creditNoteId" value={creditNoteId} />}

      <section className="grid gap-4 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm font-medium text-slate-700">
          Date
          <input
            type="date"
            required
            value={header.date}
            onChange={(e) => setHeader({ ...header, date: e.target.value })}
            className={`mt-1 ${field}`}
          />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Reason
          <select
            value={header.reason}
            onChange={(e) => setHeader({ ...header, reason: e.target.value })}
            className={`mt-1 ${field}`}
          >
            {Object.entries(CREDIT_NOTE_REASON_LABELS).map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700 sm:col-span-2">
          Details {header.reason !== "OTHER" && <span className="font-normal text-slate-500">(optional)</span>}
          <input
            value={header.reasonDetail}
            onChange={(e) => setHeader({ ...header, reasonDetail: e.target.value })}
            placeholder="e.g. 3 panels damaged in transit, returned on delivery challan 4471"
            className={`mt-1 ${field}`}
          />
        </label>
      </section>

      <section className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <h2 className="border-b border-slate-200 px-4 py-2 text-sm font-semibold">What is credited</h2>
        <table className="w-full min-w-[820px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">Invoice line</th>
              <th className="px-3 py-2 text-right">Qty left</th>
              <th className="px-3 py-2 text-right">Value left ৳</th>
              <th className="px-3 py-2 text-right">VAT</th>
              <th className="w-32 px-3 py-2 text-right">{isReturn ? "Qty returned" : "Qty (optional)"}</th>
              <th className="w-44 px-3 py-2 text-right">Value credited ৳</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row, i) => (
              <tr key={row.invoiceLineId} className={Number(row.netLeft) > 0 ? "" : "text-slate-400"}>
                <td className="px-3 py-2">
                  <span className="text-slate-500">{row.lineNo}.</span> {row.description}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {Number(row.quantityLeft)} {row.unit}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{formatTaka(row.netLeft, { symbol: false })}</td>
                <td className="px-3 py-2 text-right tabular-nums">{row.vatRate ? `${Number(row.vatRate)}%` : "—"}</td>
                <td className="px-3 py-2">
                  <input
                    aria-label={`Line ${row.lineNo} quantity returned`}
                    inputMode="decimal"
                    disabled={Number(row.netLeft) <= 0}
                    value={lines[i].quantity}
                    onChange={(e) => update(i, { quantity: e.target.value })}
                    className={`${field} text-right`}
                  />
                </td>
                <td className="px-3 py-2">
                  <div className="flex items-center gap-1">
                    <input
                      aria-label={`Line ${row.lineNo} value credited`}
                      inputMode="decimal"
                      disabled={Number(row.netLeft) <= 0}
                      value={lines[i].amount}
                      placeholder={lines[i].quantity ? "From quantity" : ""}
                      onChange={(e) => update(i, { amount: e.target.value })}
                      className={`${field} text-right`}
                    />
                    <button
                      type="button"
                      disabled={Number(row.netLeft) <= 0}
                      onClick={() => update(i, { amount: row.netLeft, quantity: isReturn ? row.quantityLeft : lines[i].quantity })}
                      className="text-xs text-brand-700 disabled:opacity-40"
                    >
                      All
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="border-t border-slate-200 px-4 py-2 text-xs text-slate-500">
          VAT is credited at each line&apos;s invoice rate. For a return, the value is worked out from the quantity at
          the line&apos;s price after discount; enter a value to override it.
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
