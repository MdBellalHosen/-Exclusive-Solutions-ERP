"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { parseReceiptPayload } from "@/lib/receipt-form";
import { requireUser } from "@/lib/session";
import { isLedgerError } from "@/modules/ledger/errors";
import { applyAdvance, recordReceipt } from "@/modules/sales/receipts";
import { draftCustomerRefund } from "@/modules/sales/refunds";

export type ReceiptActionState = { error?: string; message?: string } | undefined;

export async function recordReceiptAction(_prev: ReceiptActionState, formData: FormData): Promise<ReceiptActionState> {
  const user = await requireUser();
  const parsed = parseReceiptPayload(formData.get("payload"));
  if (!parsed.ok) return { error: parsed.error };

  let voucherId: string;
  try {
    const { chequeNo, chequeBank, chequeDate, ...receipt } = parsed.value;
    ({ voucherId } = await recordReceipt(
      prisma,
      { ...receipt, companyId: DEFAULT_COMPANY_ID, cheque: { number: chequeNo, bankName: chequeBank, date: chequeDate } },
      user,
    ));
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/receipts");
  revalidatePath(`/customers/${parsed.value.customerId}`);
  redirect(`/vouchers/${voucherId}`);
}

export async function applyAdvanceAction(_prev: ReceiptActionState, formData: FormData): Promise<ReceiptActionState> {
  const user = await requireUser();
  const customerId = String(formData.get("customerId") ?? "");
  const allocations = formData
    .getAll("invoiceId")
    .map((invoiceId, i) => ({ invoiceId: String(invoiceId), amount: String(formData.getAll("amount")[i] ?? "").trim() }))
    .filter((row) => row.amount !== "");

  let number: string;
  try {
    ({ number } = await applyAdvance(
      prisma,
      { companyId: DEFAULT_COMPANY_ID, customerId, date: String(formData.get("date") ?? ""), allocations },
      user,
    ));
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath(`/customers/${customerId}`);
  return { message: `Advance applied in ${number}.` };
}

export async function refundAction(_prev: ReceiptActionState, formData: FormData): Promise<ReceiptActionState> {
  const user = await requireUser();
  const customerId = String(formData.get("customerId") ?? "");
  let voucherId: string;
  try {
    ({ id: voucherId } = await draftCustomerRefund(
      prisma,
      {
        companyId: DEFAULT_COMPANY_ID,
        customerId,
        date: String(formData.get("date") ?? ""),
        paidFromAccountId: String(formData.get("paidFromAccountId") ?? ""),
        amount: String(formData.get("amount") ?? ""),
        reference: String(formData.get("reference") ?? ""),
      },
      user,
    ));
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/vouchers");
  redirect(`/vouchers/${voucherId}`);
}
