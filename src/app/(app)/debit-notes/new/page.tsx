import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { formatTaka } from "@/lib/money";
import { requirePermission } from "@/lib/session";
import { debitableLines } from "@/modules/purchases/debit-notes";
import { DebitNoteForm } from "../debit-note-form";

export const metadata: Metadata = { title: "New debit note" };

export default async function NewDebitNotePage({ searchParams }: { searchParams: Promise<{ bill?: string }> }) {
  await requirePermission("documents.draft");
  const { bill: billId } = await searchParams;
  if (!billId) {
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold">New debit note</h1>
        <p className="text-sm text-slate-600">
          A debit note changes a posted bill. Open the bill and choose <span className="font-medium">Debit note</span>.
        </p>
        <Link href="/bills?status=POSTED" className="text-sm text-brand-700 underline">
          Go to posted bills
        </Link>
      </div>
    );
  }
  const data = await debitableLines(prisma, DEFAULT_COMPANY_ID, billId);
  if (!data) notFound();
  const { bill, rows } = data;

  return (
    <div className="space-y-6">
      <header>
        <Link href={`/bills/${bill.id}`} className="text-sm text-slate-600 underline">
          ← {bill.number}
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">New debit note</h1>
        <p className="mt-1 text-sm text-slate-600">
          On {bill.number} of {formatDate(fromDbDate(bill.date))} from {bill.supplier.name}, total {formatTaka(bill.total.toString())}.
        </p>
      </header>
      {bill.status !== "POSTED" || bill.currency !== "BDT" ? (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Debit notes are for posted Taka bills. A draft bill can simply be edited; correct a foreign bill with a journal.
        </p>
      ) : (
        <DebitNoteForm
          billId={bill.id}
          rows={rows}
          initial={{ date: toBusinessDate(), direction: "DECREASE", reason: "", supplierDocNo: "", lines: [] }}
        />
      )}
    </div>
  );
}
