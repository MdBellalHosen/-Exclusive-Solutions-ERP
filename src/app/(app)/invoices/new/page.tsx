import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { toBusinessDate } from "@/lib/fiscal-year";
import { requirePermission } from "@/lib/session";
import { loadInvoiceFormOptions } from "../form-data";
import { InvoiceForm } from "../invoice-form";

export const metadata: Metadata = { title: "New invoice" };

export default async function NewInvoicePage({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  await requirePermission("documents.draft");
  const { customer } = await searchParams;
  const options = await loadInvoiceFormOptions(DEFAULT_COMPANY_ID);
  const today = toBusinessDate();

  return (
    <div className="space-y-6">
      <header>
        <Link href="/invoices" className="text-sm text-slate-600 underline">
          ← Invoices
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">New invoice</h1>
        {options.customers.length === 0 && (
          <p className="mt-2 text-sm text-amber-800">
            Add a customer first under{" "}
            <Link href="/customers/new" className="underline">
              Customers
            </Link>
            .
          </p>
        )}
      </header>
      <InvoiceForm
        options={options}
        today={today}
        initial={
          customer
            ? { customerId: customer, projectId: "", date: today, dueDate: "", retentionPercent: "", notes: "", lines: [] }
            : undefined
        }
      />
    </div>
  );
}
