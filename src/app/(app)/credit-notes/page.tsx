import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { CREDIT_NOTE_REASON_LABELS } from "@/lib/labels";
import { formatTaka } from "@/lib/money";
import { canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { listCreditNotes } from "@/modules/sales/credit-notes";

export const metadata: Metadata = { title: "Credit notes" };

const STATUS_STYLE: Record<string, string> = {
  DRAFT: "bg-amber-100 text-amber-900",
  POSTED: "bg-green-100 text-green-800",
  CANCELLED: "bg-slate-100 text-slate-500",
};

export default async function CreditNotesPage() {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const notes = await listCreditNotes(prisma, DEFAULT_COMPANY_ID);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Credit notes</h1>
        <p className="mt-1 text-sm text-slate-600">
          Mushak 6.7 credit notes for goods returned or prices reduced. To raise one, open the posted invoice and choose{" "}
          <span className="font-medium">Credit note</span>.
        </p>
      </header>

      {notes.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-600">
          No credit notes yet.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2">Number</th>
                <th className="px-4 py-2">Date</th>
                <th className="px-4 py-2">Customer</th>
                <th className="px-4 py-2">Invoice</th>
                <th className="px-4 py-2">Reason</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2 text-right">Total ৳</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {notes.map((note) => (
                <tr key={note.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2 font-medium">
                    <Link href={`/credit-notes/${note.id}`} className="text-brand-700 hover:underline">
                      {note.status === "POSTED" ? note.number : "Draft"}
                    </Link>
                  </td>
                  <td className="px-4 py-2 tabular-nums">{formatDate(fromDbDate(note.date))}</td>
                  <td className="px-4 py-2">{note.invoice.customer.name}</td>
                  <td className="px-4 py-2">{note.invoice.number}</td>
                  <td className="px-4 py-2">{CREDIT_NOTE_REASON_LABELS[note.reason]}</td>
                  <td className="px-4 py-2">
                    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[note.status]}`}>
                      {note.status === "POSTED" ? "Posted" : note.status === "DRAFT" ? "Draft" : "Cancelled"}
                    </span>
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatTaka(note.total.toString(), { symbol: false })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
