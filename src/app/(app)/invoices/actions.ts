"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { parseInvoicePayload } from "@/lib/invoice-form";
import { requireUser } from "@/lib/session";
import { isLedgerError } from "@/modules/ledger/errors";
import { cancelInvoice, createDraftInvoice, postInvoice, updateDraftInvoice } from "@/modules/sales/invoices";

export type InvoiceActionState = { error?: string; message?: string } | undefined;

export async function saveInvoiceAction(_prev: InvoiceActionState, formData: FormData): Promise<InvoiceActionState> {
  const user = await requireUser();
  const parsed = parseInvoicePayload(formData.get("payload"));
  if (!parsed.ok) return { error: parsed.error };

  const existingId = String(formData.get("invoiceId") ?? "");
  const input = { ...parsed.value, companyId: DEFAULT_COMPANY_ID };
  let id: string;
  try {
    ({ id } = existingId
      ? await updateDraftInvoice(prisma, existingId, input, user)
      : await createDraftInvoice(prisma, input, user));
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/invoices");
  redirect(`/invoices/${id}`);
}

export async function invoiceStatusAction(_prev: InvoiceActionState, formData: FormData): Promise<InvoiceActionState> {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  const intent = String(formData.get("intent") ?? "");
  let message: string;
  try {
    if (intent === "post") {
      const posted = await postInvoice(prisma, id, DEFAULT_COMPANY_ID, user);
      message = `Posted as ${posted.number} (sales voucher ${posted.voucherNumber}).`;
    } else if (intent === "cancel") {
      await cancelInvoice(prisma, id, DEFAULT_COMPANY_ID, user);
      message = "Invoice cancelled.";
    } else {
      return { error: "Unknown action." };
    }
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/invoices");
  revalidatePath(`/invoices/${id}`);
  return { message };
}
