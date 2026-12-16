import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CompanyLogo } from "@/components/company-logo";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { amountInWords, formatTaka, fromPaisa, toPaisa } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { getDebitNote } from "@/modules/purchases/debit-notes";
import { DebitNoteActions } from "./debit-note-actions";
import { AdminPurge } from "@/components/admin-controls";

export const metadata: Metadata = { title: "Debit note" };

const money = (value: { toString(): string }) => formatTaka(value.toString(), { symbol: false });

export default async function DebitNotePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { id } = await params;
  const note = await getDebitNote(prisma, DEFAULT_COMPANY_ID, id);
  if (!note) notFound();

  const posted = note.status === "POSTED";
  const decrease = note.direction === "DECREASE";
  const bill = note.bill;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 print:hidden">
        <Link href="/debit-notes" className="text-sm text-slate-600 underline">
          ← Debit notes
        </Link>
        {note.voucher && (
          <Link href={`/vouchers/${note.voucher.id}`} className="text-sm text-slate-600 underline">
            Voucher {note.voucher.number}
          </Link>
        )}
      </div>

      {!posted && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {note.status === "DRAFT" ? "Draft: the bill does not change until it is posted." : "Cancelled: this debit note was never posted."}
        </p>
      )}

      <article className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 print:border-0 print:p-0">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <CompanyLogo size={48} />
            <div>
              <h1 className="text-xl font-semibold">Debit note {posted ? note.number : "(draft)"}</h1>
              <p className="text-sm text-slate-600">
                {decrease ? "We owe less: goods returned or price cut" : "We owe more: price raised"}
              </p>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
            <dt className="text-slate-500">Date</dt>
            <dd className="tabular-nums">{formatDate(fromDbDate(note.date))}</dd>
            <dt className="text-slate-500">On bill</dt>
            <dd>
              <Link href={`/bills/${bill.id}`} className="hover:underline print:no-underline">
                {bill.number}
              </Link>
              {bill.supplierInvoiceNo && <span className="text-slate-500"> (their {bill.supplierInvoiceNo})</span>}
            </dd>
            <dt className="text-slate-500">Supplier&apos;s {decrease ? "Mushak 6.7" : "Mushak 6.8"}</dt>
            <dd>{note.supplierDocNo ?? "Not received yet"}</dd>
          </dl>
        </header>

        <div className="grid gap-4 text-sm sm:grid-cols-2">
          <section>
            <h2 className="text-xs font-semibold text-slate-500">From</h2>
            <p className="font-medium">{note.company.name}</p>
            <p className="whitespace-pre-line text-slate-700">{note.company.address}</p>
            <p>BIN: {note.company.bin ?? "not set"}</p>
          </section>
          <section>
            <h2 className="text-xs font-semibold text-slate-500">To</h2>
            <p className="font-medium">{bill.supplier.name}</p>
            <p className="whitespace-pre-line text-slate-700">{bill.supplier.address}</p>
            <p>BIN: {bill.supplier.bin ?? "None"}</p>
          </section>
        </div>

        <p className="text-sm">
          <span className="text-slate-500">Reason: </span>
          {note.reason}
        </p>

        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-y border-slate-300 bg-slate-50 text-left text-xs text-slate-600">
              <th className="px-2 py-2">Sl.</th>
              <th className="px-2 py-2">Description</th>
              <th className="px-2 py-2 text-right">Qty on bill</th>
              <th className="px-2 py-2 text-right">Value on bill ৳</th>
              <th className="px-2 py-2 text-right">{decrease ? "Qty returned" : "Qty"}</th>
              <th className="px-2 py-2 text-right">{decrease ? "Value reduced ৳" : "Value added ৳"}</th>
              <th className="px-2 py-2 text-right">VAT ৳</th>
              <th className="px-2 py-2 text-right">Total ৳</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {note.lines.map((line) => {
              const original = line.billLine;
              return (
                <tr key={line.id}>
                  <td className="px-2 py-2 tabular-nums">{line.lineNo}</td>
                  <td className="px-2 py-2">
                    {original.description}
                    {original.vatRate && <span className="text-xs text-slate-500"> · VAT {Number(original.vatRate.rate.toString())}%</span>}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">{Number(original.quantity.toString())}</td>
                  <td className="px-2 py-2 text-right tabular-nums">
                    {money(fromPaisa(toPaisa(original.lineTotal.toString()) - toPaisa(original.vatAmount.toString())))}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">{line.quantity ? Number(line.quantity.toString()) : "—"}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{money(line.amount)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{money(line.vatAmount)}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{money(line.lineTotal)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="border-t border-slate-300 font-semibold">
            <tr>
              <td colSpan={7} className="px-2 py-2 text-right">
                {decrease ? "Total we owe less" : "Total we owe more"}
              </td>
              <td className="px-2 py-2 text-right tabular-nums">{money(note.total)}</td>
            </tr>
          </tfoot>
        </table>
        <p className="text-sm">
          <span className="text-slate-500">In words: </span>
          <span className="font-medium">{amountInWords(note.total.toString())}</span>
        </p>
        {decrease && (
          <p className="text-xs text-slate-500">Please send us your Mushak 6.7 credit note for this amount.</p>
        )}
        <div className="grid grid-cols-2 gap-8 pt-12 text-center text-sm">
          <p className="border-t border-slate-400 pt-2">Received by (supplier)</p>
          <p className="border-t border-slate-400 pt-2">Authorised signature</p>
        </div>
      </article>

      <DebitNoteActions
        id={note.id}
        canEdit={note.status === "DRAFT" && can(user.roles, "documents.draft")}
        canPost={note.status === "DRAFT" && can(user.roles, "documents.post")}
      />
      {user.roles.includes("ADMIN") && <AdminPurge kind="debit_note" id={note.id} label={`debit note ${note.number}`} />}
    </div>
  );
}
