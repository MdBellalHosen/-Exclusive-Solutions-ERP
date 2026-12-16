"use client";

import { useActionState, useState } from "react";
import { ACCOUNT_TYPE_LABELS, ACCOUNT_TYPE_ORDER } from "@/lib/labels";
import { formatTaka, fromPaisa, toPaisa } from "@/lib/money";
import { postOpeningBalancesAction } from "../accounts/actions";

type AccountOption = { id: string; code: string; name: string; type: string };
type Amounts = Record<string, { debit: string; credit: string }>;

function paisa(value: string | undefined): bigint {
  try {
    return toPaisa(!value || value.trim() === "" ? "0" : value);
  } catch {
    return 0n;
  }
}

const cell =
  "block w-full rounded-md border border-slate-300 px-2 py-1 text-right text-sm tabular-nums focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600";

/**
 * The account journal. `clearing` is what the opening invoices, bills and advances have put on
 * 3900 Opening balances clearing: the journal starts with the opposite, so 3900 ends at zero and
 * the documents' total stands in for the receivable, payable and advance balances.
 */
export function OpeningBalancesForm({
  accounts,
  defaultDate,
  clearing,
}: {
  accounts: AccountOption[];
  defaultDate: string;
  clearing: { accountId: string; balance: string } | null;
}) {
  const [state, formAction, pending] = useActionState(postOpeningBalancesAction, undefined);
  const [date, setDate] = useState(defaultDate);
  const [amounts, setAmounts] = useState<Amounts>(() => {
    const balance = clearing ? paisa(clearing.balance) : 0n;
    if (!clearing || balance === 0n) return {};
    const offset = fromPaisa(balance < 0n ? -balance : balance);
    return { [clearing.accountId]: balance < 0n ? { debit: offset, credit: "" } : { debit: "", credit: offset } };
  });

  const totalDebit = Object.values(amounts).reduce((sum, a) => sum + paisa(a.debit), 0n);
  const totalCredit = Object.values(amounts).reduce((sum, a) => sum + paisa(a.credit), 0n);
  const difference = totalDebit - totalCredit;

  function set(id: string, side: "debit" | "credit", value: string) {
    setAmounts((current) => {
      const next = { ...(current[id] ?? { debit: "", credit: "" }), [side]: value };
      if (value.trim() !== "") next[side === "debit" ? "credit" : "debit"] = "";
      return { ...current, [id]: next };
    });
  }

  const payload = JSON.stringify({
    type: "JOURNAL",
    date,
    narration: "",
    reference: "",
    lines: Object.entries(amounts).map(([accountId, a]) => ({ accountId, debit: a.debit, credit: a.credit })),
  });

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="payload" value={payload} />

      <p className="max-w-3xl text-sm text-slate-600">
        Enter every account&apos;s balance from the old trial balance on the go-live day, except what customers, suppliers and
        employees owe or hold: those came in through steps 1 to 3, and their total is already on 3900 Opening balances
        clearing below. Debit must equal credit.
      </p>
      <label className="block max-w-xs text-sm font-medium text-slate-700">
        Go-live date (the balances are as at the start of this day)
        <input
          type="date"
          required
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm"
        />
      </label>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2">Account</th>
              <th className="w-40 px-4 py-2 text-right">Debit (৳)</th>
              <th className="w-40 px-4 py-2 text-right">Credit (৳)</th>
            </tr>
          </thead>
          {ACCOUNT_TYPE_ORDER.map((type) => {
            const ofType = accounts.filter((account) => account.type === type);
            if (ofType.length === 0) return null;
            return (
              <tbody key={type} className="divide-y divide-slate-100">
                <tr className="bg-slate-50">
                  <th colSpan={3} className="px-4 py-1.5 text-left text-xs font-semibold uppercase text-slate-500">
                    {ACCOUNT_TYPE_LABELS[type]}
                  </th>
                </tr>
                {ofType.map((account) => (
                  <tr key={account.id}>
                    <td className="px-4 py-1.5">
                      <span className="tabular-nums text-slate-500">{account.code}</span> {account.name}
                    </td>
                    <td className="px-4 py-1.5">
                      <input
                        aria-label={`${account.code} debit`}
                        inputMode="decimal"
                        value={amounts[account.id]?.debit ?? ""}
                        onChange={(e) => set(account.id, "debit", e.target.value)}
                        className={cell}
                      />
                    </td>
                    <td className="px-4 py-1.5">
                      <input
                        aria-label={`${account.code} credit`}
                        inputMode="decimal"
                        value={amounts[account.id]?.credit ?? ""}
                        onChange={(e) => set(account.id, "credit", e.target.value)}
                        className={cell}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            );
          })}
          <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold">
            <tr>
              <td className="px-4 py-2">Total</td>
              <td className="px-4 py-2 text-right tabular-nums">{formatTaka(fromPaisa(totalDebit), { symbol: false })}</td>
              <td className="px-4 py-2 text-right tabular-nums">{formatTaka(fromPaisa(totalCredit), { symbol: false })}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <p role="status" className={difference === 0n ? "text-sm text-green-700" : "text-sm font-medium text-red-700"}>
        {difference === 0n
          ? totalDebit > 0n
            ? "Debit equals credit. Ready to post."
            : "Enter the balance of each account from the old books."
          : `Difference: ${formatTaka(fromPaisa(difference < 0n ? -difference : difference))}. Debit must equal credit; check the old trial balance.`}
      </p>

      {state?.error && (
        <p role="alert" className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending || difference !== 0n || totalDebit === 0n}
        onClick={(e) => {
          if (!window.confirm("Post the opening balances? This can only be undone by reversing the voucher.")) {
            e.preventDefault();
          }
        }}
        className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
      >
        {pending ? "Posting…" : "Post opening balances"}
      </button>
    </form>
  );
}
