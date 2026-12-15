import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/session";
import { debitableLines, getDebitNote } from "@/modules/purchases/debit-notes";
import { DebitNoteForm } from "../../debit-note-form";

export const metadata: Metadata = { title: "Edit debit note" };

export default async function EditDebitNotePage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("documents.draft");
  const { id } = await params;
  const note = await getDebitNote(prisma, DEFAULT_COMPANY_ID, id);
  if (!note) notFound();
  if (note.status !== "DRAFT") redirect(`/debit-notes/${id}`);
  const data = await debitableLines(prisma, DEFAULT_COMPANY_ID, note.billId);
  if (!data) notFound();

  return (
    <div className="space-y-6">
      <header>
        <Link href={`/debit-notes/${id}`} className="text-sm text-slate-600 underline">
          ← Draft debit note
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">Edit debit note on {data.bill.number}</h1>
      </header>
      <DebitNoteForm
        billId={note.billId}
        debitNoteId={note.id}
        rows={data.rows}
        initial={{
          date: fromDbDate(note.date),
          direction: note.direction,
          reason: note.reason,
          supplierDocNo: note.supplierDocNo ?? "",
          lines: note.lines.map((line) => ({
            billLineId: line.billLineId,
            quantity: line.quantity ? String(Number(line.quantity.toString())) : "",
            amount: line.amount.toString(),
          })),
        }}
      />
    </div>
  );
}
