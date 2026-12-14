"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { parseVoucherPayload } from "@/lib/voucher-form";
import { isLedgerError } from "@/modules/ledger/errors";
import {
  cancelVoucher,
  createDraftVoucher,
  postVoucher,
  reverseVoucher,
  submitVoucher,
  updateDraftVoucher,
} from "@/modules/ledger/vouchers";

export type ActionState = { error?: string; message?: string } | undefined;

/** Saves the voucher form as a draft, and submits it when "Save and submit" was pressed. */
export async function saveVoucherAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = parseVoucherPayload(formData.get("payload"));
  if (!parsed.ok) return { error: parsed.error };

  const existingId = String(formData.get("voucherId") ?? "").trim();
  const submitNow = formData.get("intent") === "submit";
  const input = { ...parsed.value, companyId: DEFAULT_COMPANY_ID };

  let id: string;
  try {
    ({ id } = existingId
      ? await updateDraftVoucher(prisma, existingId, input, user)
      : await createDraftVoucher(prisma, input, user));
    if (submitNow) await submitVoucher(prisma, id, DEFAULT_COMPANY_ID, user);
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }

  revalidatePath("/vouchers");
  redirect(`/vouchers/${id}`);
}

/** Submit, post, cancel or reverse a voucher from its page. The service checks permissions. */
export async function voucherStatusAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  const intent = String(formData.get("intent") ?? "");

  let message: string;
  let goTo: string | null = null;
  try {
    switch (intent) {
      case "submit":
        await submitVoucher(prisma, id, DEFAULT_COMPANY_ID, user);
        message = "Submitted for posting.";
        break;
      case "post": {
        const posted = await postVoucher(prisma, id, DEFAULT_COMPANY_ID, user);
        message = `Posted as ${posted.number}.`;
        break;
      }
      case "cancel":
        await cancelVoucher(prisma, id, DEFAULT_COMPANY_ID, user);
        message = "Voucher cancelled.";
        break;
      case "reverse": {
        const reversal = await reverseVoucher(prisma, id, DEFAULT_COMPANY_ID, user, {
          date: String(formData.get("date") ?? ""),
          reason: String(formData.get("reason") ?? ""),
        });
        message = `Reversed by ${reversal.number}.`;
        goTo = `/vouchers/${reversal.id}`;
        break;
      }
      default:
        return { error: "Unknown action." };
    }
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }

  revalidatePath("/vouchers");
  revalidatePath(`/vouchers/${id}`);
  if (goTo) redirect(goTo);
  return { message };
}
