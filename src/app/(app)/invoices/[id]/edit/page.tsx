import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { fromPaisa, toPaisa } from "@/lib/money";
import { requirePermission } from "@/lib/session";
import { getInvoice } from "@/modules/sales/invoices";
import { loadInvoiceFormOptions } from "../../form-data";
import { InvoiceForm } from "../../invoice-form";

export const metadata: Metadata = { title: "Edit invoice" };

function retentionPercent(total: string, retention: string): string {
  const t = toPaisa(total);
  if (t === 0n) return "";
  const r = toPaisa(retention);
  if (r === 0n) return "";
  // Back to a percent with 2 decimals for the form.
  return fromPaisa((r * 10000n + t / 2n) / t);
}

export default async function EditInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("documents.draft");
  const { id } = await params;
  const invoice = await getInvoice(prisma, DEFAULT_COMPANY_ID, id);
  if (!invoice) notFound();
  if (invoice.status !== "DRAFT") redirect(`/invoices/${id}`);
  const options = await loadInvoiceFormOptions(DEFAULT_COMPANY_ID);

  return (
    <div className="space-y-6">
      <header>
        <Link href={`/invoices/${id}`} className="text-sm text-slate-600 underline">
          ← Back to the invoice
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">Edit draft invoice</h1>
      </header>
      <InvoiceForm
        options={options}
        today={toBusinessDate()}
        invoiceId={id}
        initial={{
          customerId: invoice.customerId,
          projectId: invoice.projectId ?? "",
          date: fromDbDate(invoice.date),
          dueDate: invoice.dueDate ? fromDbDate(invoice.dueDate) : "",
          retentionPercent: retentionPercent(invoice.total.toString(), invoice.retentionAmount.toString()),
          notes: invoice.notes ?? "",
          lines: invoice.lines.map((line) => ({
            description: line.description,
            unit: line.unit ?? "",
            quantity: line.quantity.toString(),
            unitPrice: line.unitPrice.toString(),
            discount: Number(line.discount) === 0 ? "" : line.discount.toString(),
            vatRateId: line.vatRateId ?? "",
            incomeAccountId: line.incomeAccountId,
          })),
        }}
      />
    </div>
  );
}
