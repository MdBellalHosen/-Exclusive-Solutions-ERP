"use server";

import { revalidatePath } from "next/cache";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { addMoneyAccount } from "@/modules/banking/books";
import { isLedgerError } from "@/modules/ledger/errors";

export type BankingActionState = { error?: string; message?: string } | undefined;

export async function addMoneyAccountAction(_prev: BankingActionState, formData: FormData): Promise<BankingActionState> {
  const user = await requireUser();
  let code: string;
  try {
    ({ code } = await addMoneyAccount(
      prisma,
      { companyId: DEFAULT_COMPANY_ID, kind: String(formData.get("kind") ?? ""), name: String(formData.get("name") ?? "") },
      user,
    ));
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/banking");
  return { message: `Added as account ${code}.` };
}
