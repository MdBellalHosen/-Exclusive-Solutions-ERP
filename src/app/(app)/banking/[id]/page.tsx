import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { PrintButton } from "@/components/ui/print-button";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { VOUCHER_TYPE_LABELS } from "@/lib/labels";
import { formatTaka } from "@/lib/money";
import { canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { moneyBook } from "@/modules/banking/books";

export const metadata: Metadata = { title: "Cash and bank book" };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const amount = (value: string) => (Number(value) === 0 ? "" : formatTaka(value, { symbol: false }));
const TITLES = { CASH: "Cash book", BANK: "Bank book", WALLET: "Wallet book" } as const;

function monthStart(date: string): string {
  return `${date.slice(0, 8)}01`;
}

export default async function MoneyBookPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { id } = await params;
  const query = await searchParams;
  const today = toBusinessDate();
  const to = query.to && ISO.test(query.to) ? query.to : today;
  const from = query.from && ISO.test(query.from) ? query.from : monthStart(to);
  const book = await moneyBook(prisma, DEFAULT_COMPANY_ID, id, from, to);
  if (!book) notFound();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 print:hidden">
        <Link href="/banking" className="text-sm text-slate-600 underline">
          ← Cash and bank
        </Link>
        <div className="flex items-end gap-3">
          <form method="get" className="flex items-end gap-2">
            <label className="text-sm font-medium text-slate-700">
              From
              <input type="date" name="from" defaultValue={from} className="mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            </label>
            <label className="text-sm font-medium text-slate-700">
              To
              <input type="date" name="to" defaultValue={to} className="mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            </label>
            <button type="submit" className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
              Show
            </button>
          </form>
          {book.account.kind === "BANK" && (
            <Link href={`/banking/${book.account.id}/reconcile`} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
              Reconcile
            </Link>
          )}
          <PrintButton />
        </div>
      </div>

      <header>
        <p className="hidden text-sm text-slate-500 print:block">Exclusive Solutions Ltd.</p>
        <h1 className="text-2xl font-semibold">
          {TITLES[book.account.kind]}: {book.account.code} {book.account.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600 tabular-nums">
          {formatDate(from)} to {formatDate(to)}
        </p>
      </header>

      {book.wentNegative && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          Cash went below zero on {formatDate(book.wentNegative.date)} ({formatTaka(book.wentNegative.balance)}). Cash cannot be
          negative: a receipt is missing or a payment was entered from the wrong account.
        </p>
      )}

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white print:border-0">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2">Voucher</th>
              <th className="px-3 py-2">Party</th>
              <th className="px-3 py-2">Details</th>
              <th className="px-3 py-2 text-right">In ৳</th>
              <th className="px-3 py-2 text-right">Out ৳</th>
              <th className="px-3 py-2 text-right">Balance ৳</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-slate-100 text-slate-600">
              <td className="px-3 py-2" colSpan={5}>
                Opening balance on {formatDate(from)}
              </td>
              <td className="px-3 py-2 text-right tabular-nums">{formatTaka(book.opening, { symbol: false })}</td>
            </tr>
            {book.days.map((day) => (
              <DaySection key={day.date} day={day} />
            ))}
            {book.days.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-6 text-center text-slate-500">
                  Nothing in or out in this period.
                </td>
              </tr>
            )}
          </tbody>
          <tfoot className="border-t border-slate-300 font-semibold">
            <tr>
              <td className="px-3 py-2" colSpan={3}>
                Closing balance on {formatDate(to)}
              </td>
              <td className="px-3 py-2 text-right tabular-nums">{amount(book.received)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{amount(book.paid)}</td>
              <td className={`px-3 py-2 text-right tabular-nums ${Number(book.closing) < 0 ? "text-red-700" : ""}`}>
                {formatTaka(book.closing, { symbol: false })}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

function DaySection({
  day,
}: {
  day: { date: string; closing: string; lines: { voucherId: string; number: string; type: string; party: string | null; narration: string; received: string; paid: string; balance: string }[] };
}) {
  return (
    <>
      <tr className="bg-slate-50/60">
        <td colSpan={6} className="px-3 py-1 text-xs font-semibold text-slate-600 tabular-nums">
          {formatDate(day.date)}
        </td>
      </tr>
      {day.lines.map((line, i) => (
        <tr key={`${line.voucherId}-${i}`} className="border-b border-slate-100">
          <td className="px-3 py-2">
            <Link href={`/vouchers/${line.voucherId}`} className="text-brand-700 hover:underline print:text-inherit">
              {line.number}
            </Link>{" "}
            <span className="text-xs text-slate-500">{VOUCHER_TYPE_LABELS[line.type]}</span>
          </td>
          <td className="px-3 py-2">{line.party ?? ""}</td>
          <td className="px-3 py-2 text-slate-600">{line.narration}</td>
          <td className="px-3 py-2 text-right tabular-nums">{amount(line.received)}</td>
          <td className="px-3 py-2 text-right tabular-nums">{amount(line.paid)}</td>
          <td className={`px-3 py-2 text-right tabular-nums ${Number(line.balance) < 0 ? "text-red-700" : ""}`}>
            {formatTaka(line.balance, { symbol: false })}
          </td>
        </tr>
      ))}
      <tr className="border-b border-slate-200 text-xs text-slate-500">
        <td colSpan={5} className="px-3 py-1 text-right">
          Day closing
        </td>
        <td className="px-3 py-1 text-right tabular-nums">{formatTaka(day.closing, { symbol: false })}</td>
      </tr>
    </>
  );
}
