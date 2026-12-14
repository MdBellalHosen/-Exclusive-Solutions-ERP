"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { parseBillPayload } from "@/lib/bill-form";
import { requireUser } from "@/lib/session";
import { isLedgerError } from "@/modules/ledger/errors";
import { cancelBill, createDraftBill, postBill, updateDraftBill } from "@/modules/purchases/bills";

export type BillActionState = { error?: string; message?: string } | undefined;

export async function saveBillAction(_prev: BillActionState, formData: FormData): Promise<BillActionState> {
  const user = await requireUser();
  const parsed = parseBillPayload(formData.get("payload"));
  if (!parsed.ok) return { error: parsed.error };
  const existingId = String(formData.get("billId") ?? "");
  const input = { ...parsed.value, companyId: DEFAULT_COMPANY_ID };
  let id: string;
  try {
    ({ id } = existingId ? await updateDraftBill(prisma, existingId, input, user) : await createDraftBill(prisma, input, user));
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/bills");
  redirect(`/bills/${id}`);
}

export async function billStatusAction(_prev: BillActionState, formData: FormData): Promise<BillActionState> {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  const intent = String(formData.get("intent") ?? "");
  let message: string;
  try {
    if (intent === "post") {
      const posted = await postBill(prisma, id, DEFAULT_COMPANY_ID, user);
      message = `Posted as ${posted.number} (purchase voucher ${posted.voucherNumber}).${posted.inputVatClaimed ? " Input VAT claimed." : ""}`;
    } else if (intent === "cancel") {
      await cancelBill(prisma, id, DEFAULT_COMPANY_ID, user);
      message = "Bill cancelled.";
    } else {
      return { error: "Unknown action." };
    }
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/bills");
  revalidatePath(`/bills/${id}`);
  return { message };
}
