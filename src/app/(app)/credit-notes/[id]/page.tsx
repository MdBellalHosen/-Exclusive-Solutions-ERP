import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CompanyLogo } from "@/components/company-logo";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { CREDIT_NOTE_REASON_LABELS } from "@/lib/labels";
import { amountInWords, formatTaka, fromPaisa, toPaisa } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { getCreditNote } from "@/modules/sales/credit-notes";
import { CreditNoteActions } from "./credit-note-actions";
import { AdminPurge } from "@/components/admin-controls";

export const metadata: Metadata = { title: "Credit note" };

const money = (value: { toString(): string }) => formatTaka(value.toString(), { symbol: false });

function dhakaDateTime(instant: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(instant);
}

export default async function CreditNotePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { id } = await params;
  const note = await getCreditNote(prisma, DEFAULT_COMPANY_ID, id);
  if (!note) notFound();

  const posted = note.status === "POSTED";
  const invoice = note.invoice;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 print:hidden">
        <Link href="/credit-notes" className="text-sm text-slate-600 underline">
          ← Credit notes
        </Link>
        {note.voucher && (
          <Link href={`/vouchers/${note.voucher.id}`} className="text-sm text-slate-600 underline">
            Voucher {note.voucher.number}
          </Link>
        )}
      </div>

      {!posted && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {note.status === "DRAFT"
            ? "Draft: not a credit note until it is posted."
            : "Cancelled: this credit note was never posted."}
        </p>
      )}

      {/* Mushak 6.7 credit note layout. Confirm the final print format with the VAT consultant. */}
      <article className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 print:border-0 print:p-0">
        <header className="relative text-center">
          <CompanyLogo size={64} className="absolute left-0 top-0" />
          <p className="text-xs text-slate-500">Mushak-6.7 · মূসক-৬.৭</p>
          <h1 className="text-xl font-semibold">Credit Note · ক্রেডিট নোট</h1>
        </header>

        <div className="grid gap-4 text-sm sm:grid-cols-2">
          <section>
            <h2 className="text-xs font-semibold text-slate-500">Supplier</h2>
            <p className="font-medium">{note.company.name}</p>
            <p className="whitespace-pre-line text-slate-700">{note.company.address}</p>
            <p>BIN: {note.company.bin ?? <span className="font-medium text-red-700">not set</span>}</p>
          </section>
          <section>
            <h2 className="text-xs font-semibold text-slate-500">Buyer</h2>
            <p className="font-medium">{invoice.customer.name}</p>
            <p className="whitespace-pre-line text-slate-700">{invoice.customer.address}</p>
            <p>BIN: {invoice.customer.bin ?? "None"}</p>
          </section>
        </div>

        <dl className="grid gap-2 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-slate-500">Credit note no.</dt>
            <dd className="font-medium">{posted ? note.mushakNumber : "Draft"}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Date</dt>
            <dd className="font-medium tabular-nums">{formatDate(fromDbDate(note.date))}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Issued at</dt>
            <dd className="font-medium tabular-nums">
              {note.voucher?.postedAt ? dhakaDateTime(note.voucher.postedAt) : "Not issued"}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Against tax invoice</dt>
            <dd className="font-medium">
              <Link href={`/invoices/${invoice.id}`} className="hover:underline print:no-underline">
                {invoice.mushakNumber ?? invoice.number}
              </Link>{" "}
              <span className="font-normal tabular-nums">of {formatDate(fromDbDate(invoice.date))}</span>
            </dd>
          </div>
          <div className="sm:col-span-4">
            <dt className="text-slate-500">Reason</dt>
            <dd className="font-medium">
              {CREDIT_NOTE_REASON_LABELS[note.reason]}
              {note.reasonDetail && <span className="font-normal">: {note.reasonDetail}</span>}
            </dd>
          </div>
        </dl>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] border-collapse text-sm">
            <thead>
              <tr className="border-y border-slate-300 bg-slate-50 text-left text-xs text-slate-600">
                <th className="px-2 py-2">Sl.</th>
                <th className="px-2 py-2">Description</th>
                <th className="px-2 py-2 text-right">Qty on invoice</th>
                <th className="px-2 py-2 text-right">Value on invoice ৳</th>
                <th className="px-2 py-2 text-right">Qty returned</th>
                <th className="px-2 py-2 text-right">Value reduced ৳</th>
                <th className="px-2 py-2 text-right">SD</th>
                <th className="px-2 py-2 text-right">VAT reduced ৳</th>
                <th className="px-2 py-2 text-right">Total reduced ৳</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {note.lines.map((line) => {
                const original = line.invoiceLine;
                const value = fromPaisa(toPaisa(original.lineTotal.toString()) - toPaisa(original.vatAmount.toString()));
                return (
                  <tr key={line.id}>
                    <td className="px-2 py-2 tabular-nums">{line.lineNo}</td>
                    <td className="px-2 py-2">
                      {original.description}
                      {original.vatRate && (
                        <span className="text-xs text-slate-500"> · VAT {Number(original.vatRate.rate.toString())}%</span>
                      )}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{Number(original.quantity.toString())}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{money(value)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {line.quantity ? Number(line.quantity.toString()) : "—"}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{money(line.amount)}</td>
                    <td className="px-2 py-2 text-right text-slate-400">—</td>
                    <td className="px-2 py-2 text-right tabular-nums">{money(line.vatAmount)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{money(line.lineTotal)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t border-slate-300 text-sm">
              <tr>
                <td colSpan={8} className="px-2 py-1 text-right text-slate-500">
                  Value reduced
                </td>
                <td className="px-2 py-1 text-right tabular-nums">{money(note.subtotal)}</td>
              </tr>
              <tr>
                <td colSpan={8} className="px-2 py-1 text-right text-slate-500">
                  VAT reduced
                </td>
                <td className="px-2 py-1 text-right tabular-nums">{money(note.vatTotal)}</td>
              </tr>
              <tr className="font-semibold">
                <td colSpan={8} className="px-2 py-1 text-right">
                  Total credited
                </td>
                <td className="px-2 py-1 text-right tabular-nums">{money(note.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>

        <p className="text-sm">
          <span className="text-slate-500">In words: </span>
          <span className="font-medium">{amountInWords(note.total.toString())}</span>
        </p>

        <div className="grid grid-cols-2 gap-8 pt-12 text-center text-sm">
          <p className="border-t border-slate-400 pt-2">Received by (buyer)</p>
          <p className="border-t border-slate-400 pt-2">Authorised signature (supplier)</p>
        </div>
      </article>

      <CreditNoteActions
        id={note.id}
        canEdit={note.status === "DRAFT" && can(user.roles, "documents.draft")}
        canPost={note.status === "DRAFT" && can(user.roles, "documents.post")}
      />
      {user.roles.includes("ADMIN") && <AdminPurge kind="credit_note" id={note.id} label={`credit note ${note.number}`} />}
    </div>
  );
}
