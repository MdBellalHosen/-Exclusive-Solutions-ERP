"use client";

import { useActionState, useState } from "react";
import { ACCOUNT_TYPE_LABELS, ACCOUNT_TYPE_ORDER, VOUCHER_TYPE_HELP, VOUCHER_TYPE_LABELS } from "@/lib/labels";
import { formatTaka, fromPaisa, toPaisa } from "@/lib/money";
import type { VoucherFormLine, VoucherFormValues } from "@/lib/voucher-form";
import { saveVoucherAction } from "./actions";

export type AccountOption = { id: string; code: string; name: string; type: string; isMoney: boolean };
export type Option = { id: string; label: string };

type Line = VoucherFormLine & { key: number };

const TYPES = ["PAYMENT", "RECEIPT", "JOURNAL", "CONTRA"] as const;

const field =
  "block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600";

function emptyLine(key: number): Line {
  return { key, accountId: "", debit: "", credit: "", partyId: "", projectId: "", narration: "" };
}

function paisa(value: string): bigint {
  try {
    return toPaisa(value.trim() === "" ? "0" : value);
  } catch {
    return 0n;
  }
}

export function VoucherForm({
  accounts,
  parties,
  projects,
  today,
  voucherId,
  initial,
}: {
  accounts: AccountOption[];
  parties: Option[];
  projects: Option[];
  today: string;
  voucherId?: string;
  initial?: VoucherFormValues;
}) {
  const [state, formAction, pending] = useActionState(saveVoucherAction, undefined);
  const [type, setType] = useState<string>(initial?.type ?? "PAYMENT");
  const [date, setDate] = useState(initial?.date ?? today);
  const [narration, setNarration] = useState(initial?.narration ?? "");
  const [reference, setReference] = useState(initial?.reference ?? "");
  const [lines, setLines] = useState<Line[]>(() => {
    const start = initial?.lines.length ? initial.lines : [emptyLine(0), emptyLine(1)];
    return start.map((line, i) => ({ ...line, key: i }));
  });
  const [nextKey, setNextKey] = useState(lines.length);

  const totalDebit = lines.reduce((sum, line) => sum + paisa(line.debit), 0n);
  const totalCredit = lines.reduce((sum, line) => sum + paisa(line.credit), 0n);
  const difference = totalDebit - totalCredit;

  function update(key: number, change: Partial<VoucherFormLine>) {
    setLines((current) =>
      current.map((line) => {
        if (line.key !== key) return line;
        const next = { ...line, ...change };
        // A line is either a debit or a credit: typing one clears the other.
        if (change.debit !== undefined && change.debit.trim() !== "") next.credit = "";
        if (change.credit !== undefined && change.credit.trim() !== "") next.debit = "";
        return next;
      }),
    );
  }

  function addLine() {
    setLines((current) => [...current, emptyLine(nextKey)]);
    setNextKey((key) => key + 1);
  }

  function removeLine(key: number) {
    setLines((current) => (current.length > 2 ? current.filter((line) => line.key !== key) : current));
  }

  const payload = JSON.stringify({
    type,
    date,
    narration,
    reference,
    lines: lines.map((line) => ({
      accountId: line.accountId,
      debit: line.debit,
      credit: line.credit,
      partyId: line.partyId,
      projectId: line.projectId,
      narration: line.narration,
    })),
  });

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="payload" value={payload} />
      {voucherId && <input type="hidden" name="voucherId" value={voucherId} />}

      <section className="grid gap-4 rounded-lg border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm font-medium text-slate-700">
          Type
          <select value={type} onChange={(e) => setType(e.target.value)} className={`mt-1 ${field}`}>
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {VOUCHER_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">
          Date
          <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className={`mt-1 ${field}`} />
        </label>
        <label className="text-sm font-medium text-slate-700 sm:col-span-2">
          Reference <span className="font-normal text-slate-500">(cheque no., bill no.)</span>
          <input value={reference} onChange={(e) => setReference(e.target.value)} className={`mt-1 ${field}`} />
        </label>
        <label className="text-sm font-medium text-slate-700 sm:col-span-2 lg:col-span-4">
          Narration
          <input
            value={narration}
            onChange={(e) => setNarration(e.target.value)}
            placeholder="What this voucher is for"
            className={`mt-1 ${field}`}
          />
        </label>
        <p className="text-xs text-slate-500 sm:col-span-2 lg:col-span-4">{VOUCHER_TYPE_HELP[type]}</p>
      </section>

      <section className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">Account</th>
              {parties.length > 0 && <th className="px-3 py-2">Party</th>}
              {projects.length > 0 && <th className="px-3 py-2">Project</th>}
              <th className="px-3 py-2">Line note</th>
              <th className="w-36 px-3 py-2 text-right">Debit (৳)</th>
              <th className="w-36 px-3 py-2 text-right">Credit (৳)</th>
              <th className="w-10 px-3 py-2">
                <span className="sr-only">Remove</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lines.map((line, i) => (
              <tr key={line.key}>
                <td className="px-3 py-2">
                  <select
                    aria-label={`Line ${i + 1} account`}
                    value={line.accountId}
                    onChange={(e) => update(line.key, { accountId: e.target.value })}
                    className={field}
                  >
                    <option value="">Choose an account</option>
                    {ACCOUNT_TYPE_ORDER.map((accountType) => (
                      <optgroup key={accountType} label={ACCOUNT_TYPE_LABELS[accountType]}>
                        {accounts
                          .filter((account) => account.type === accountType)
                          .map((account) => (
                            <option key={account.id} value={account.id}>
                              {account.code} {account.name}
                            </option>
                          ))}
                      </optgroup>
                    ))}
                  </select>
                </td>
                {parties.length > 0 && (
                  <td className="px-3 py-2">
                    <select
                      aria-label={`Line ${i + 1} party`}
                      value={line.partyId}
                      onChange={(e) => update(line.key, { partyId: e.target.value })}
                      className={field}
                    >
                      <option value="">None</option>
                      {parties.map((party) => (
                        <option key={party.id} value={party.id}>
                          {party.label}
                        </option>
                      ))}
                    </select>
                  </td>
                )}
                {projects.length > 0 && (
                  <td className="px-3 py-2">
                    <select
                      aria-label={`Line ${i + 1} project`}
                      value={line.projectId}
                      onChange={(e) => update(line.key, { projectId: e.target.value })}
                      className={field}
                    >
                      <option value="">None</option>
                      {projects.map((project) => (
                        <option key={project.id} value={project.id}>
                          {project.label}
                        </option>
                      ))}
                    </select>
                  </td>
                )}
                <td className="px-3 py-2">
                  <input
                    aria-label={`Line ${i + 1} note`}
                    value={line.narration}
                    onChange={(e) => update(line.key, { narration: e.target.value })}
                    className={field}
                  />
                </td>
                <td className="px-3 py-2">
                  <input
                    aria-label={`Line ${i + 1} debit`}
                    inputMode="decimal"
                    value={line.debit}
                    onChange={(e) => update(line.key, { debit: e.target.value })}
                    className={`${field} text-right tabular-nums`}
                  />
                </td>
                <td className="px-3 py-2">
                  <input
                    aria-label={`Line ${i + 1} credit`}
                    inputMode="decimal"
                    value={line.credit}
                    onChange={(e) => update(line.key, { credit: e.target.value })}
                    className={`${field} text-right tabular-nums`}
                  />
                </td>
                <td className="px-3 py-2 text-center">
                  <button
                    type="button"
                    onClick={() => removeLine(line.key)}
                    disabled={lines.length <= 2}
                    aria-label={`Remove line ${i + 1}`}
                    className="text-slate-400 hover:text-red-600 disabled:opacity-30"
                  >
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-slate-200 bg-slate-50 font-medium">
            <tr>
              <td className="px-3 py-2" colSpan={2 + (parties.length > 0 ? 1 : 0) + (projects.length > 0 ? 1 : 0) - 1}>
                <button type="button" onClick={addLine} className="text-sm text-brand-700 underline">
                  + Add line
                </button>
              </td>
              <td className="px-3 py-2 text-right text-slate-500">Total</td>
              <td className="px-3 py-2 text-right tabular-nums">{formatTaka(fromPaisa(totalDebit), { symbol: false })}</td>
              <td className="px-3 py-2 text-right tabular-nums">{formatTaka(fromPaisa(totalCredit), { symbol: false })}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </section>

      <p
        role="status"
        className={difference === 0n ? "text-sm text-green-700" : "text-sm font-medium text-red-700"}
      >
        {difference === 0n
          ? totalDebit > 0n
            ? "Debit equals credit."
            : "Enter the amounts."
          : `Difference: ${formatTaka(fromPaisa(difference < 0n ? -difference : difference))} more ${difference > 0n ? "debit" : "credit"} than ${difference > 0n ? "credit" : "debit"}.`}
      </p>

      {state?.error && (
        <p role="alert" className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">
          {state.error}
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        <button
          type="submit"
          name="intent"
          value="draft"
          disabled={pending}
          className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          Save draft
        </button>
        <button
          type="submit"
          name="intent"
          value="submit"
          disabled={pending || difference !== 0n || totalDebit === 0n}
          className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save and submit for posting"}
        </button>
      </div>
    </form>
  );
}
