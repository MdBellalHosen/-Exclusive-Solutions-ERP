"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { bounceCheque, cancelCheque, clearCheque, recordCheque } from "@/modules/banking/cheques";
import { isLedgerError } from "@/modules/ledger/errors";

export type ChequeActionState = { error?: string; message?: string } | undefined;

export async function chequeStatusAction(_prev: ChequeActionState, formData: FormData): Promise<ChequeActionState> {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  const intent = String(formData.get("intent") ?? "");
  const date = String(formData.get("date") ?? "");
  const reason = String(formData.get("reason") ?? "");
  let message: string;
  try {
    if (intent === "clear") {
      await clearCheque(prisma, id, DEFAULT_COMPANY_ID, date, user);
      message = "Marked cleared.";
    } else if (intent === "bounce") {
      const { reversal } = await bounceCheque(
        prisma,
        id,
        DEFAULT_COMPANY_ID,
        { date, reason, reverseVoucher: formData.get("reverse") === "on" },
        user,
      );
      message = reversal ? `Marked bounced; the receipt was reversed by ${reversal}.` : "Marked bounced.";
    } else if (intent === "cancel") {
      await cancelCheque(prisma, id, DEFAULT_COMPANY_ID, reason, user);
      message = "Cheque cancelled.";
    } else {
      return { error: "Unknown action." };
    }
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/cheques");
  return { message };
}

export async function recordChequeAction(_prev: ChequeActionState, formData: FormData): Promise<ChequeActionState> {
  const user = await requireUser();
  const text = (name: string) => String(formData.get(name) ?? "");
  try {
    await recordCheque(
      prisma,
      {
        companyId: DEFAULT_COMPANY_ID,
        direction: text("direction"),
        chequeNo: text("chequeNo"),
        bankName: text("bankName"),
        chequeDate: text("chequeDate"),
        amount: text("amount"),
        partyId: text("partyId"),
        bankAccountId: text("bankAccountId"),
        notes: text("notes"),
      },
      user,
    );
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/cheques");
  redirect("/cheques?view=pending");
}
