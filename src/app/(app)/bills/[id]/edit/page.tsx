import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { requirePermission } from "@/lib/session";
import { getBill } from "@/modules/purchases/bills";
import { BillForm } from "../../bill-form";
import { loadBillFormOptions } from "../../form-data";

export const metadata: Metadata = { title: "Edit bill" };

export default async function EditBillPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("documents.draft");
  const { id } = await params;
  const bill = await getBill(prisma, DEFAULT_COMPANY_ID, id);
  if (!bill) notFound();
  if (bill.status !== "DRAFT") redirect(`/bills/${id}`);
  const options = await loadBillFormOptions(DEFAULT_COMPANY_ID);

  return (
    <div className="space-y-6">
      <header>
        <Link href={`/bills/${id}`} className="text-sm text-slate-600 underline">
          ← Draft bill
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">Edit bill from {bill.supplier.name}</h1>
      </header>
      <BillForm
        options={options}
        today={toBusinessDate()}
        billId={bill.id}
        initial={{
          supplierId: bill.supplierId,
          supplierInvoiceNo: bill.supplierInvoiceNo ?? "",
          projectId: bill.projectId ?? "",
          date: fromDbDate(bill.date),
          dueDate: bill.dueDate ? fromDbDate(bill.dueDate) : "",
          fxRate: bill.currency === "BDT" ? "" : String(Number(bill.fxRate.toString())),
          importBillId: bill.importBillId ?? "",
          notes: bill.notes ?? "",
          lines: bill.lines.map((line) => ({
            description: line.description,
            quantity: String(Number(line.quantity.toString())),
            unitPrice: line.unitPrice.toString(),
            vatRateId: line.vatRateId ?? "",
            accountId: line.expenseAccountId,
            projectId: line.projectId ?? "",
            costType: line.costType ?? "",
          })),
        }}
      />
    </div>
  );
}
