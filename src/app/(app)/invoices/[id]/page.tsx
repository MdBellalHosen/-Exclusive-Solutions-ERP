import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CompanyLogo } from "@/components/company-logo";
import { OpeningDocument } from "@/components/opening-document";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { amountInWords, formatTaka, fromPaisa, toPaisa } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { addDays } from "@/lib/report-periods";
import { requireUser } from "@/lib/session";
import { getInvoice } from "@/modules/sales/invoices";
import { AdminPurge, AdminReopen } from "@/components/admin-controls";
import { toBusinessDate } from "@/lib/fiscal-year";
import { InvoiceActions } from "./invoice-actions";
import { RepeatInvoiceForm } from "./repeat-form";

export const metadata: Metadata = { title: "Invoice" };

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

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { id } = await params;
  const invoice = await getInvoice(prisma, DEFAULT_COMPANY_ID, id);
  if (!invoice) notFound();
  if (invoice.isOpening) {
    return (
      <OpeningDocument
        kind="invoice"
        number={invoice.number}
        party={invoice.customer.name}
        partyHref={`/customers/${invoice.customerId}`}
        date={invoice.date}
        dueDate={invoice.dueDate}
        rows={[
          ["Still owed at go-live", formatTaka(fromPaisa(toPaisa(invoice.total.toString()) - toPaisa(invoice.retentionAmount.toString())))],
          ["Retention held", formatTaka(invoice.retentionAmount.toString())],
          ["Project", invoice.project ? `${invoice.project.code} ${invoice.project.name}` : "—"],
        ]}
        voucher={invoice.voucher}
        status={invoice.status}
      />
    );
  }

  const posted = invoice.status === "POSTED";
  const retention = toPaisa(invoice.retentionAmount.toString());
  const dueNow = fromPaisa(toPaisa(invoice.total.toString()) - retention);
  const invoiceDate = fromDbDate(invoice.date);
  const invoiceDay = Number(invoiceDate.slice(8, 10));
  const canRepeat =
    invoice.status !== "CANCELLED" && !invoice.milestoneId && retention === 0n && !invoice.recurringInvoiceId && can(user.roles, "documents.draft");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 print:hidden">
        <Link href="/invoices" className="text-sm text-slate-600 underline">
          ← Invoices
        </Link>
        {invoice.voucher && (
          <Link href={`/vouchers/${invoice.voucher.id}`} className="text-sm text-slate-600 underline">
            Sales voucher {invoice.voucher.number}
          </Link>
        )}
      </div>

      {!posted && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {invoice.status === "DRAFT"
            ? "Draft: not a tax invoice until it is posted."
            : "Cancelled: this invoice was never posted."}
        </p>
      )}

      {/* Mushak 6.3 tax invoice layout. Confirm the final print format with the VAT consultant. */}
      <article className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 print:border-0 print:p-0">
        <header className="relative text-center">
          <CompanyLogo size={64} className="absolute left-0 top-0" />
          <p className="text-xs text-slate-500">Mushak-6.3 · মূসক-৬.৩</p>
          <h1 className="text-xl font-semibold">Tax Invoice · কর চালানপত্র</h1>
        </header>

        <div className="grid gap-4 text-sm sm:grid-cols-2">
          <section>
            <h2 className="text-xs font-semibold text-slate-500">Seller</h2>
            <p className="font-medium">{invoice.company.name}</p>
            <p className="whitespace-pre-line text-slate-700">{invoice.company.address}</p>
            <p>
              BIN: {invoice.company.bin ?? <span className="font-medium text-red-700">not set</span>}
            </p>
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
            <dt className="text-slate-500">Invoice no.</dt>
            <dd className="font-medium">{posted ? invoice.mushakNumber : "Draft"}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Date</dt>
            <dd className="font-medium tabular-nums">{formatDate(fromDbDate(invoice.date))}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Issued at</dt>
            <dd className="font-medium tabular-nums">
              {invoice.voucher?.postedAt ? dhakaDateTime(invoice.voucher.postedAt) : "Not issued"}
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Due date</dt>
            <dd className="font-medium tabular-nums">{invoice.dueDate ? formatDate(fromDbDate(invoice.dueDate)) : "None"}</dd>
          </div>
          {invoice.project && (
            <div className="sm:col-span-4">
              <dt className="text-slate-500">Project</dt>
              <dd className="font-medium">
                <Link href={`/projects/${invoice.projectId}`} className="hover:underline print:no-underline">
                  {invoice.project.code} {invoice.project.name}
                </Link>
                {invoice.milestone && <span className="font-normal text-slate-600"> · milestone: {invoice.milestone.name}</span>}
              </dd>
            </div>
          )}
        </dl>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] border-collapse text-sm">
            <thead>
              <tr className="border-y border-slate-300 bg-slate-50 text-left text-xs text-slate-600">
                <th className="px-2 py-2">Sl.</th>
                <th className="px-2 py-2">Description</th>
                <th className="px-2 py-2">Unit</th>
                <th className="px-2 py-2 text-right">Qty</th>
                <th className="px-2 py-2 text-right">Unit price ৳</th>
                <th className="px-2 py-2 text-right">Value ৳</th>
                <th className="px-2 py-2 text-right">SD</th>
                <th className="px-2 py-2 text-right">VAT rate</th>
                <th className="px-2 py-2 text-right">VAT ৳</th>
                <th className="px-2 py-2 text-right">Total incl. taxes ৳</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoice.lines.map((line) => {
                const vat = toPaisa(line.vatAmount.toString());
                const value = fromPaisa(toPaisa(line.lineTotal.toString()) - vat);
                return (
                  <tr key={line.id}>
                    <td className="px-2 py-2 tabular-nums">{line.lineNo}</td>
                    <td className="px-2 py-2">{line.description}</td>
                    <td className="px-2 py-2">{line.unit ?? ""}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{Number(line.quantity.toString())}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{money(line.unitPrice)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{money(value)}</td>
                    <td className="px-2 py-2 text-right text-slate-400">—</td>
                    <td className="px-2 py-2 text-right tabular-nums">
                      {line.vatRate ? `${Number(line.vatRate.rate.toString())}%` : "—"}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums">{money(line.vatAmount)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{money(line.lineTotal)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="border-t border-slate-300 text-sm">
              <tr>
                <td colSpan={9} className="px-2 py-1 text-right text-slate-500">
                  Value before discount
                </td>
                <td className="px-2 py-1 text-right tabular-nums">{money(invoice.subtotal)}</td>
              </tr>
              {Number(invoice.discountTotal) > 0 && (
                <tr>
                  <td colSpan={9} className="px-2 py-1 text-right text-slate-500">
                    Discount
                  </td>
                  <td className="px-2 py-1 text-right tabular-nums">−{money(invoice.discountTotal)}</td>
                </tr>
              )}
              <tr>
                <td colSpan={9} className="px-2 py-1 text-right text-slate-500">
                  VAT
                </td>
                <td className="px-2 py-1 text-right tabular-nums">{money(invoice.vatTotal)}</td>
              </tr>
              <tr className="font-semibold">
                <td colSpan={9} className="px-2 py-1 text-right">
                  Total including taxes
                </td>
                <td className="px-2 py-1 text-right tabular-nums">{money(invoice.total)}</td>
              </tr>
              {retention > 0n && (
                <>
                  <tr>
                    <td colSpan={9} className="px-2 py-1 text-right text-slate-500">
                      Retention held until the defect liability period ends
                    </td>
                    <td className="px-2 py-1 text-right tabular-nums">{money(invoice.retentionAmount)}</td>
                  </tr>
                  <tr className="font-semibold">
                    <td colSpan={9} className="px-2 py-1 text-right">
                      Payable now
                    </td>
                    <td className="px-2 py-1 text-right tabular-nums">{money(dueNow)}</td>
                  </tr>
                </>
              )}
            </tfoot>
          </table>
        </div>

        <p className="text-sm">
          <span className="text-slate-500">In words: </span>
          <span className="font-medium">{amountInWords(invoice.total.toString())}</span>
        </p>
        {invoice.notes && <p className="whitespace-pre-line text-sm text-slate-600">{invoice.notes}</p>}

        <div className="grid grid-cols-2 gap-8 pt-12 text-center text-sm">
          <p className="border-t border-slate-400 pt-2">Received by (buyer)</p>
          <p className="border-t border-slate-400 pt-2">Authorised signature (seller)</p>
        </div>
      </article>

      {(invoice.creditNotes.length > 0 || (posted && can(user.roles, "documents.draft"))) && (
        <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-sm print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Credit notes</h2>
            {posted && can(user.roles, "documents.draft") && (
              <Link href={`/credit-notes/new?invoice=${invoice.id}`} className="text-brand-700 underline">
                New credit note (Mushak 6.7)
              </Link>
            )}
          </div>
          {invoice.creditNotes.length === 0 ? (
            <p className="text-slate-600">None. Raise one for goods returned or a price reduced on this invoice.</p>
          ) : (
            <ul className="space-y-1">
              {invoice.creditNotes.map((note) => (
                <li key={note.id} className="tabular-nums">
                  <Link href={`/credit-notes/${note.id}`} className="font-medium text-brand-700 underline">
                    {note.status === "POSTED" ? note.number : "Draft"}
                  </Link>{" "}
                  of {formatDate(fromDbDate(note.date))}: {formatTaka(note.total.toString())}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {invoice.recurringInvoice && (
        <p className="rounded-md border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700 print:hidden">
          Made from the contract{" "}
          <Link href="/invoices/recurring" className="font-medium text-brand-700 underline">
            {invoice.recurringInvoice.name}
          </Link>
          . Check the lines and the service period before posting.
        </p>
      )}

      {canRepeat && (
        <details className="rounded-xl border border-slate-200 bg-white p-4 text-sm print:hidden">
          <summary className="cursor-pointer font-semibold">Bill this on a schedule (O&amp;M, maintenance, consultancy)</summary>
          <p className="mt-2 text-slate-600">
            The same customer and lines are billed every month, quarter, half year or year. Each time, a draft invoice is made with the
            service period in its notes, to check and post.
          </p>
          <div className="mt-3">
            <RepeatInvoiceForm
              invoiceId={invoice.id}
              name={invoice.project ? `${invoice.project.code} contract` : `${invoice.customer.name} contract`.slice(0, 80)}
              day={invoiceDay}
              start={addDays(invoiceDate, 1)}
            />
          </div>
        </details>
      )}

      <InvoiceActions
        id={invoice.id}
        canEdit={invoice.status === "DRAFT" && can(user.roles, "documents.draft")}
        canPost={invoice.status === "DRAFT" && can(user.roles, "documents.post")}
        canCancel={invoice.status === "DRAFT" && can(user.roles, "documents.draft")}
      />
      {user.roles.includes("ADMIN") && invoice.status === "POSTED" && !invoice.isOpening && (
        <AdminReopen kind="invoice" id={invoice.id} today={toBusinessDate()} />
      )}
      {user.roles.includes("ADMIN") && <AdminPurge kind="invoice" id={invoice.id} label={`invoice ${invoice.number}`} />}
    </div>
  );
}
