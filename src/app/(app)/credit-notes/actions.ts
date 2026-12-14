"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { isLedgerError } from "@/modules/ledger/errors";
import {
  cancelCreditNote,
  createDraftCreditNote,
  postCreditNote,
  updateDraftCreditNote,
  type CreditNoteLineInput,
} from "@/modules/sales/credit-notes";

export type CreditNoteActionState = { error?: string; message?: string } | undefined;

type Payload = { invoiceId: string; date: string; reason: string; reasonDetail: string; lines: CreditNoteLineInput[] };

function parsePayload(raw: FormDataEntryValue | null): Payload | null {
  if (typeof raw !== "string" || raw === "") return null;
  try {
    const data = JSON.parse(raw) as Record<string, unknown>;
    const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
    const rows = Array.isArray(data.lines) ? data.lines.slice(0, 200) : [];
    return {
      invoiceId: text(data.invoiceId),
      date: text(data.date),
      reason: text(data.reason),
      reasonDetail: text(data.reasonDetail),
      lines: rows.map((row) => {
        const r = (row ?? {}) as Record<string, unknown>;
        return { invoiceLineId: text(r.invoiceLineId), quantity: text(r.quantity), amount: text(r.amount) };
      }),
    };
  } catch {
    return null;
  }
}

export async function saveCreditNoteAction(
  _prev: CreditNoteActionState,
  formData: FormData,
): Promise<CreditNoteActionState> {
  const user = await requireUser();
  const payload = parsePayload(formData.get("payload"));
  if (!payload) return { error: "The form could not be read. Reload and try again." };
  const existingId = String(formData.get("creditNoteId") ?? "");
  let id: string;
  try {
    ({ id } = existingId
      ? await updateDraftCreditNote(prisma, existingId, { ...payload, companyId: DEFAULT_COMPANY_ID }, user)
      : await createDraftCreditNote(prisma, { ...payload, companyId: DEFAULT_COMPANY_ID }, user));
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/credit-notes");
  redirect(`/credit-notes/${id}`);
}

export async function creditNoteStatusAction(
  _prev: CreditNoteActionState,
  formData: FormData,
): Promise<CreditNoteActionState> {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  const intent = String(formData.get("intent") ?? "");
  let message: string;
  try {
    if (intent === "post") {
      const posted = await postCreditNote(prisma, id, DEFAULT_COMPANY_ID, user);
      message =
        Number(posted.customerCredit) > 0
          ? `Posted as ${posted.number}. The invoice was already paid, so ৳${posted.customerCredit} is now a credit for the customer: use it on a later invoice or refund it from the customer page.`
          : `Posted as ${posted.number}.`;
    } else if (intent === "cancel") {
      await cancelCreditNote(prisma, id, DEFAULT_COMPANY_ID, user);
      message = "Credit note cancelled.";
    } else {
      return { error: "Unknown action." };
    }
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/credit-notes");
  revalidatePath(`/credit-notes/${id}`);
  revalidatePath("/invoices");
  return { message };
}
