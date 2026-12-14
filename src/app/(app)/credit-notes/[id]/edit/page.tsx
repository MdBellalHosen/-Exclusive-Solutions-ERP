import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/session";
import { getCreditNote } from "@/modules/sales/credit-notes";
import { CreditNoteForm } from "../../credit-note-form";
import { loadCreditableInvoice } from "../../form-data";

export const metadata: Metadata = { title: "Edit credit note" };

export default async function EditCreditNotePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("documents.draft");
  const { id } = await params;
  const note = await getCreditNote(prisma, DEFAULT_COMPANY_ID, id);
  if (!note) notFound();
  if (note.status !== "DRAFT") redirect(`/credit-notes/${id}`);
  const data = await loadCreditableInvoice(DEFAULT_COMPANY_ID, note.invoiceId);
  if (!data) notFound();

  return (
    <div className="space-y-6">
      <header>
        <Link href={`/credit-notes/${id}`} className="text-sm text-slate-600 underline">
          ← Draft credit note
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">Edit credit note against {data.invoice.number}</h1>
      </header>
      <CreditNoteForm
        invoiceId={note.invoiceId}
        creditNoteId={note.id}
        rows={data.rows}
        initial={{
          date: fromDbDate(note.date),
          reason: note.reason,
          reasonDetail: note.reasonDetail ?? "",
          lines: note.lines.map((line) => ({
            invoiceLineId: line.invoiceLineId,
            quantity: line.quantity ? String(Number(line.quantity.toString())) : "",
            amount: line.amount.toString(),
          })),
        }}
      />
    </div>
  );
}
