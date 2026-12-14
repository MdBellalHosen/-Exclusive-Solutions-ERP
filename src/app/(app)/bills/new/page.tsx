import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { toBusinessDate } from "@/lib/fiscal-year";
import { requirePermission } from "@/lib/session";
import { BillForm } from "../bill-form";
import { loadBillFormOptions } from "../form-data";

export const metadata: Metadata = { title: "New bill" };

export default async function NewBillPage({ searchParams }: { searchParams: Promise<{ supplier?: string; project?: string }> }) {
  await requirePermission("documents.draft");
  const { supplier, project } = await searchParams;
  const options = await loadBillFormOptions(DEFAULT_COMPANY_ID);
  const today = toBusinessDate();

  return (
    <div className="space-y-6">
      <header>
        <Link href="/bills" className="text-sm text-slate-600 underline">
          ← Bills
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">New bill</h1>
        <p className="mt-1 text-sm text-slate-600">
          Enter the supplier&apos;s invoice as it is. It is saved as a draft; posting records what we owe.
        </p>
      </header>
      {options.suppliers.length === 0 ? (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Add a supplier first.{" "}
          <Link href="/suppliers/new" className="underline">
            New supplier
          </Link>
        </p>
      ) : (
        <BillForm
          options={options}
          today={today}
          initial={{
            supplierId: options.suppliers.some((s) => s.id === supplier) ? (supplier as string) : "",
            supplierInvoiceNo: "",
            projectId: options.projects.some((p) => p.id === project) ? (project as string) : "",
            date: today,
            dueDate: "",
            fxRate: "",
            notes: "",
            lines: [],
          }}
        />
      )}
    </div>
  );
}
