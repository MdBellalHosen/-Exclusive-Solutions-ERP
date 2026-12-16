import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { formatTaka, fromPaisa, toPaisa } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { chequesDue, listCheques } from "@/modules/banking/cheques";
import { ChequeRowActions } from "./cheque-row-actions";
import { AdminPurge } from "@/components/admin-controls";

export const metadata: Metadata = { title: "Cheque register" };

const VIEWS = [
  { key: "due", label: "Due this week" },
  { key: "pending", label: "All pending" },
  { key: "cleared", label: "Cleared" },
  { key: "bounced", label: "Bounced" },
  { key: "cancelled", label: "Cancelled" },
] as const;
const DIRECTIONS = [
  { key: "", label: "Issued and received" },
  { key: "RECEIVED", label: "Received" },
  { key: "ISSUED", label: "Issued" },
] as const;

const STATE_STYLE = { OVERDUE: "text-red-700 font-medium", TODAY: "text-amber-800 font-medium", SOON: "" } as const;

export default async function ChequesPage({ searchParams }: { searchParams: Promise<{ view?: string; direction?: string }> }) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const query = await searchParams;
  const view = VIEWS.find((v) => v.key === query.view)?.key ?? "due";
  const direction = query.direction === "ISSUED" || query.direction === "RECEIVED" ? query.direction : undefined;
  const today = toBusinessDate();
  const canChange = can(user.roles, "documents.post");

  type Row = Awaited<ReturnType<typeof listCheques>>[number] & { date: string; state: "OVERDUE" | "TODAY" | "SOON" | null };
  const rows: Row[] =
    view === "due"
      ? (await chequesDue(prisma, DEFAULT_COMPANY_ID, today))
          .filter((c) => !direction || c.direction === direction)
          .map((c) => ({ ...c, bankAccount: null }))
      : (
          await listCheques(prisma, DEFAULT_COMPANY_ID, {
            direction,
            status: view === "pending" ? "PENDING" : view === "cleared" ? "CLEARED" : view === "bounced" ? "BOUNCED" : "CANCELLED",
          })
        ).map((c) => ({ ...c, date: fromDbDate(c.chequeDate), state: null }));
  const total = fromPaisa(rows.reduce((sum, c) => sum + toPaisa(c.amount.toString()), 0n));
  const href = (v: string, d?: string) => `/cheques?view=${v}${d ? `&direction=${d}` : ""}`;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Cheque register</h1>
          <p className="mt-1 text-sm text-slate-600">
            Cheques we issue and receive. Cheques entered on a receipt or payment come here on their own; post-dated
            ones show under &ldquo;Due this week&rdquo; when their date comes near.
          </p>
        </div>
        {can(user.roles, "documents.draft") && (
          <Link href="/cheques/new" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Record a cheque
          </Link>
        )}
      </header>

      <nav aria-label="Views" className="flex flex-wrap gap-2">
        {VIEWS.map((v) => (
          <Link
            key={v.key}
            href={href(v.key, direction)}
            className={`rounded-full px-3 py-1 text-sm ${view === v.key ? "bg-slate-900 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"}`}
          >
            {v.label}
          </Link>
        ))}
        <span className="mx-2 border-l border-slate-200" />
        {DIRECTIONS.map((d) => (
          <Link
            key={d.key}
            href={href(view, d.key || undefined)}
            className={`rounded-full px-3 py-1 text-sm ${(direction ?? "") === d.key ? "bg-slate-200 text-slate-900" : "text-slate-600"}`}
          >
            {d.label}
          </Link>
        ))}
      </nav>

      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-600">
          {view === "due" ? "No cheques due this week." : "No cheques here."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="text-left text-xs">
              <tr>
                <th className="px-3 py-2">Date on cheque</th>
                <th className="px-3 py-2">Cheque</th>
                <th className="px-3 py-2">In / out</th>
                <th className="px-3 py-2">Party</th>
                <th className="px-3 py-2">Voucher</th>
                <th className="px-3 py-2 text-right">Amount ৳</th>
                <th className="px-3 py-2">{view === "due" || view === "pending" ? "Mark" : "Notes"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((cheque) => (
                <tr key={cheque.id}>
                  <td className={`px-3 py-2 tabular-nums ${cheque.state ? STATE_STYLE[cheque.state] : ""}`}>
                    {formatDate(cheque.date)}
                    {cheque.state === "OVERDUE" && <span className="block text-xs">Past its date</span>}
                    {cheque.state === "TODAY" && <span className="block text-xs">Today</span>}
                  </td>
                  <td className="px-3 py-2">
                    <span className="font-medium">{cheque.chequeNo}</span>
                    <span className="block text-xs text-slate-500">{cheque.bankName}</span>
                  </td>
                  <td className="px-3 py-2">{cheque.direction === "RECEIVED" ? "Received" : "Issued"}</td>
                  <td className="px-3 py-2">{cheque.party?.name ?? ""}</td>
                  <td className="px-3 py-2">
                    {cheque.voucher && (
                      <Link href={`/vouchers/${cheque.voucher.id}`} className="text-brand-700 hover:underline">
                        {cheque.voucher.number ?? "Draft"}
                      </Link>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatTaka(cheque.amount.toString(), { symbol: false })}</td>
                  <td className="px-3 py-2">
                    {cheque.status === "PENDING" && canChange ? (
                      <ChequeRowActions
                        id={cheque.id}
                        direction={cheque.direction}
                        today={today}
                        canReverse={cheque.direction === "RECEIVED" && cheque.voucher?.status === "POSTED"}
                      />
                    ) : (
                      <span className="whitespace-pre-line text-xs text-slate-500">
                        {cheque.clearedOn ? `Cleared ${formatDate(fromDbDate(cheque.clearedOn))}` : (cheque.notes ?? "")}
                      </span>
                    )}
                    {user.roles.includes("ADMIN") && (
                      <div className="mt-1 text-xs">
                        <AdminPurge kind="cheque" id={cheque.id} label={`cheque ${cheque.chequeNo}`} compact stay />
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold">
              <tr>
                <td className="px-3 py-2" colSpan={5}>
                  {rows.length} cheque{rows.length === 1 ? "" : "s"}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">{formatTaka(total, { symbol: false })}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
