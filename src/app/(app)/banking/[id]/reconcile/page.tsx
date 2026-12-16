import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PrintButton } from "@/components/ui/print-button";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { formatTaka } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { reconciliationView } from "@/modules/banking/reconciliation";
import { LedgerError } from "@/modules/ledger/errors";
import { CompleteForm, ImportStatementForm, SimpleAction, UnmatchedLineActions } from "./reconcile-forms";

export const metadata: Metadata = { title: "Bank reconciliation" };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const money = (value: string) => formatTaka(value, { symbol: false });

export default async function ReconcilePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ date?: string; balance?: string }>;
}) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { id } = await params;
  const query = await searchParams;
  const statementDate = query.date && ISO.test(query.date) ? query.date : toBusinessDate();
  const balanceParam = query.balance?.trim() && /^-?[\d,]+(\.\d{1,2})?$/.test(query.balance.trim()) ? query.balance.trim().replace(/,/g, "") : null;

  let view;
  try {
    view = await reconciliationView(prisma, DEFAULT_COMPANY_ID, id, statementDate, balanceParam);
  } catch (error) {
    if (error instanceof LedgerError) notFound();
    throw error;
  }
  const canWork = can(user.roles, "banking.reconcile");
  const bookAccounts = await prisma.account.findMany({
    where: { companyId: DEFAULT_COMPANY_ID, isGroup: false, active: true, type: { in: ["EXPENSE", "INCOME"] } },
    orderBy: { code: "asc" },
    select: { id: true, code: true, name: true },
  });
  const ready = view.unmatched.length === 0 && view.difference === "0.00";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 print:hidden">
        <Link href={`/banking/${id}`} className="text-sm text-slate-600 underline">
          ← Bank book
        </Link>
        <div className="flex items-end gap-3">
          <form method="get" className="flex items-end gap-2">
            <label className="text-sm font-medium text-slate-700">
              Statement date
              <input type="date" name="date" defaultValue={statementDate} className="mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            </label>
            <label className="text-sm font-medium text-slate-700">
              Closing balance on statement (৳)
              <input
                name="balance"
                inputMode="decimal"
                defaultValue={view.statementBalance ?? ""}
                className="mt-1 block w-40 rounded-md border border-slate-300 px-2 py-1.5 text-right text-sm"
              />
            </label>
            <button type="submit" className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
              Show
            </button>
          </form>
          <PrintButton />
        </div>
      </div>

      <header>
        <p className="hidden text-sm text-slate-500 print:block">Exclusive Solutions Ltd.</p>
        <h1 className="text-2xl font-semibold">
          Bank reconciliation: {view.account.code} {view.account.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600">As at {formatDate(statementDate)}</p>
      </header>

      {canWork && <ImportStatementForm accountId={id} />}

      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="mb-3 text-lg font-semibold">Reconciliation statement</h2>
        <dl className="grid max-w-xl grid-cols-[1fr_auto] gap-y-1 text-sm tabular-nums">
          <dt>Balance per bank statement{view.statementBalanceFromFile ? " (from the imported file)" : ""}</dt>
          <dd className="text-right">{view.statementBalance === null ? "Enter it above" : money(view.statementBalance)}</dd>
          <dt className="text-slate-600">Add: money in the books, not yet on the statement</dt>
          <dd className="text-right">{money(view.inTransitTotal)}</dd>
          <dt className="text-slate-600">Less: cheques and payments not yet presented</dt>
          <dd className="text-right">({money(view.unpresentedTotal)})</dd>
          <dt className="border-t border-slate-300 pt-1 font-semibold">Adjusted bank balance</dt>
          <dd className="border-t border-slate-300 pt-1 text-right font-semibold">{view.adjustedBank === null ? "—" : money(view.adjustedBank)}</dd>
          <dt className="font-semibold">Balance per books</dt>
          <dd className="text-right font-semibold">{money(view.bookBalance)}</dd>
          <dt className={view.difference === "0.00" ? "text-green-700" : "text-red-700"}>Difference</dt>
          <dd className={`text-right ${view.difference === "0.00" ? "text-green-700" : "font-semibold text-red-700"}`}>
            {view.difference === null ? "—" : money(view.difference)}
          </dd>
        </dl>
        {canWork && (
          <div className="mt-4 flex flex-wrap items-start gap-3">
            <CompleteForm accountId={id} statementDate={statementDate} statementBalance={view.statementBalance ?? ""} ready={ready} />
            <SimpleAction accountId={id} intent="auto" label="Match again automatically" />
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Bank lines not in the books ({view.unmatched.length})</h2>
        {view.unmatched.length === 0 ? (
          <p className="text-sm text-slate-600">Every bank line up to this date is matched.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Bank says</th>
                  <th className="px-3 py-2 text-right">In ৳</th>
                  <th className="px-3 py-2 text-right">Out ৳</th>
                  <th className="px-3 py-2">Match or book</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {view.unmatched.map((line) => (
                  <tr key={line.id}>
                    <td className="px-3 py-2 tabular-nums">{formatDate(line.date)}</td>
                    <td className="px-3 py-2">
                      {line.description}
                      {line.reference && <span className="block text-xs text-slate-500">Ref {line.reference}</span>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{line.direction === "IN" ? money(line.amount) : ""}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{line.direction === "OUT" ? money(line.amount) : ""}</td>
                    <td className="px-3 py-2">
                      {canWork && (
                        <UnmatchedLineActions
                          accountId={id}
                          lineId={line.id}
                          candidates={line.candidates.map((c) => ({ id: c.id, label: `${c.number} · ${formatDate(c.date)}${c.party ? ` · ${c.party}` : ""}` }))}
                          bookAccounts={bookAccounts.map((a) => ({ id: a.id, label: `${a.code} ${a.name}` }))}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {[
        { title: "Money in the books, not yet on the statement", rows: view.inTransit },
        { title: "Cheques and payments not yet presented", rows: view.unpresented },
      ].map((group) => (
        <section key={group.title} className="space-y-2">
          <h2 className="text-lg font-semibold">
            {group.title} ({group.rows.length})
          </h2>
          {group.rows.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full min-w-[720px] text-sm">
                <tbody className="divide-y divide-slate-100">
                  {group.rows.map((entry) => (
                    <tr key={entry.id}>
                      <td className="px-3 py-2 tabular-nums">{formatDate(entry.date)}</td>
                      <td className="px-3 py-2">
                        <Link href={`/vouchers/${entry.voucherId}`} className="text-brand-700 hover:underline print:text-inherit">
                          {entry.number}
                        </Link>
                      </td>
                      <td className="px-3 py-2">{entry.party ?? ""}</td>
                      <td className="px-3 py-2 text-slate-600">{entry.narration}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{money(entry.amount)}</td>
                      <td className="px-3 py-2 text-right">
                        {canWork && (
                          <SimpleAction
                            accountId={id}
                            intent="clear"
                            label="Cleared earlier"
                            fields={{ entryId: entry.id }}
                            className="text-xs text-slate-500 underline"
                          />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ))}

      <section className="space-y-2 print:hidden">
        <h2 className="text-lg font-semibold">Matched ({view.matched.length})</h2>
        {view.matched.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full min-w-[720px] text-sm">
              <tbody className="divide-y divide-slate-100">
                {view.matched.map((line) => (
                  <tr key={line.id}>
                    <td className="px-3 py-2 tabular-nums">{formatDate(line.date)}</td>
                    <td className="px-3 py-2">{line.description}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {line.direction === "IN" ? "+" : "−"}
                      {money(line.amount)}
                    </td>
                    <td className="px-3 py-2">
                      {line.voucher && (
                        <Link href={`/vouchers/${line.voucher.id}`} className="text-brand-700 hover:underline">
                          {line.voucher.number}
                        </Link>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {canWork && <SimpleAction accountId={id} intent="unmatch" label="Unmatch" fields={{ lineId: line.id }} className="text-xs text-slate-500 underline" />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {view.history.length > 0 && (
        <section className="space-y-2 print:hidden">
          <h2 className="text-lg font-semibold">Completed reconciliations</h2>
          <ul className="space-y-1 text-sm">
            {view.history.map((r) => (
              <li key={r.id} className="tabular-nums">
                {formatDate(r.statementDate)}: bank {money(r.statementBalance)}, books {money(r.bookBalance)}
                {r.completedBy && <span className="text-slate-500"> · by {r.completedBy}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
