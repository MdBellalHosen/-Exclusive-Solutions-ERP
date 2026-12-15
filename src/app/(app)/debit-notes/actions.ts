"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { isLedgerError } from "@/modules/ledger/errors";
import {
  cancelDebitNote,
  createDraftDebitNote,
  postDebitNote,
  updateDraftDebitNote,
  type DebitNoteLineInput,
} from "@/modules/purchases/debit-notes";

export type DebitNoteActionState = { error?: string; message?: string } | undefined;

function parsePayload(raw: FormDataEntryValue | null) {
  if (typeof raw !== "string" || raw === "") return null;
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
    const rows = Array.isArray(data.lines) ? data.lines.slice(0, 200) : [];
    return {
      billId: text(data.billId),
      date: text(data.date),
      direction: text(data.direction),
      reason: text(data.reason),
      supplierDocNo: text(data.supplierDocNo),
      lines: rows.map((row): DebitNoteLineInput => {
        const r = (row ?? {}) as Record<string, unknown>;
        return { billLineId: text(r.billLineId), quantity: text(r.quantity), amount: text(r.amount) };
      }),
    };
  } catch {
    return null;
  }
}

export async function saveDebitNoteAction(_prev: DebitNoteActionState, formData: FormData): Promise<DebitNoteActionState> {
  const user = await requireUser();
  const payload = parsePayload(formData.get("payload"));
  if (!payload) return { error: "The form could not be read. Reload and try again." };
  const existingId = String(formData.get("debitNoteId") ?? "");
  let id: string;
  try {
    ({ id } = existingId
      ? await updateDraftDebitNote(prisma, existingId, { ...payload, companyId: DEFAULT_COMPANY_ID }, user)
      : await createDraftDebitNote(prisma, { ...payload, companyId: DEFAULT_COMPANY_ID }, user));
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/debit-notes");
  redirect(`/debit-notes/${id}`);
}

export async function debitNoteStatusAction(_prev: DebitNoteActionState, formData: FormData): Promise<DebitNoteActionState> {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  const intent = String(formData.get("intent") ?? "");
  let message: string;
  try {
    if (intent === "post") {
      const posted = await postDebitNote(prisma, id, DEFAULT_COMPANY_ID, user);
      message =
        Number(posted.supplierOwesUs) > 0
          ? `Posted as ${posted.number}. The bill was already paid, so ৳${posted.supplierOwesUs} is owed back by the supplier: set it off against their next bill.`
          : `Posted as ${posted.number}.`;
    } else if (intent === "cancel") {
      await cancelDebitNote(prisma, id, DEFAULT_COMPANY_ID, user);
      message = "Debit note cancelled.";
    } else {
      return { error: "Unknown action." };
    }
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/debit-notes");
  revalidatePath(`/debit-notes/${id}`);
  revalidatePath("/bills");
  return { message };
}
