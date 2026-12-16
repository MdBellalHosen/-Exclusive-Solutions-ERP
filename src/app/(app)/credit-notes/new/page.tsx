import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { toBusinessDate } from "@/lib/fiscal-year";
import { formatTaka } from "@/lib/money";
import { requirePermission } from "@/lib/session";
import { CreditNoteForm } from "../credit-note-form";
import { loadCreditableInvoice } from "../form-data";

export const metadata: Metadata = { title: "New credit note" };

export default async function NewCreditNotePage({ searchParams }: { searchParams: Promise<{ invoice?: string }> }) {
  await requirePermission("documents.draft");
  const { invoice: invoiceId } = await searchParams;
  if (!invoiceId) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">New credit note</h1>
        <p className="text-sm text-slate-600">
          A credit note always belongs to a posted invoice. Open the invoice and choose{" "}
          <span className="font-medium">Credit note</span>.
        </p>
        <Link href="/invoices?status=POSTED" className="text-sm text-brand-700 underline">
          Go to posted invoices
        </Link>
      </div>
    );
  }
  const data = await loadCreditableInvoice(DEFAULT_COMPANY_ID, invoiceId);
  if (!data) notFound();
  const { invoice, rows } = data;

  return (
    <div className="space-y-6">
      <header>
        <Link href={`/invoices/${invoice.id}`} className="text-sm text-slate-600 underline">
          ← {invoice.number}
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">New credit note</h1>
        <p className="mt-1 text-sm text-slate-600">
          Against {invoice.number} of {formatDate(fromDbDate(invoice.date))} to {invoice.customer.name}, total{" "}
          {formatTaka(invoice.total.toString())}. It is saved as a draft; posting gives it its Mushak 6.7 number.
        </p>
      </header>
      {invoice.status !== "POSTED" ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Only posted invoices can be credited. A draft invoice can simply be edited or cancelled.
        </p>
      ) : (
        <CreditNoteForm
          invoiceId={invoice.id}
          rows={rows}
          initial={{ date: toBusinessDate(), reason: "RETURN", reasonDetail: "", lines: [] }}
        />
      )}
    </div>
  );
}
