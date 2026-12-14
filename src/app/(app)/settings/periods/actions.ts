"use server";

import { revalidatePath } from "next/cache";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { isLedgerError } from "@/modules/ledger/errors";
import { addFiscalYear, lockPeriod, unlockPeriod } from "@/modules/ledger/periods";

export type PeriodActionState = { error?: string; message?: string } | undefined;

export async function periodAction(_prev: PeriodActionState, formData: FormData): Promise<PeriodActionState> {
  const user = await requireUser();
  const intent = String(formData.get("intent") ?? "");
  const periodId = String(formData.get("periodId") ?? "");

  let message: string;
  try {
    if (intent === "lock") {
      await lockPeriod(prisma, periodId, DEFAULT_COMPANY_ID, user);
      message = "Locked.";
    } else if (intent === "unlock") {
      await unlockPeriod(prisma, periodId, DEFAULT_COMPANY_ID, user, String(formData.get("reason") ?? ""));
      message = "Unlocked.";
    } else if (intent === "add-year") {
      const year = await addFiscalYear(prisma, DEFAULT_COMPANY_ID, String(formData.get("date") ?? ""), user);
      message = `Fiscal year ${year.label} added.`;
    } else {
      return { error: "Unknown action." };
    }
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }

  revalidatePath("/settings/periods");
  return { message };
}
