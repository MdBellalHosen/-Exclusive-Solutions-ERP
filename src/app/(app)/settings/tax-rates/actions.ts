"use server";

import { revalidatePath } from "next/cache";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { isLedgerError } from "@/modules/ledger/errors";
import { addTaxRate, endTaxRate } from "@/modules/setup/tax-rates";

export type TaxRateActionState = { error?: string; message?: string } | undefined;

export async function addTaxRateAction(_prev: TaxRateActionState, formData: FormData): Promise<TaxRateActionState> {
  const user = await requireUser();
  const text = (name: string) => String(formData.get(name) ?? "");
  try {
    await addTaxRate(
      prisma,
      {
        companyId: DEFAULT_COMPANY_ID,
        code: text("code"),
        name: text("name"),
        kind: text("kind"),
        rate: text("rate"),
        effectiveFrom: text("effectiveFrom"),
        description: text("description"),
      },
      user,
    );
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/settings/tax-rates");
  return { message: "Rate added." };
}

export async function endTaxRateAction(_prev: TaxRateActionState, formData: FormData): Promise<TaxRateActionState> {
  const user = await requireUser();
  try {
    await endTaxRate(prisma, String(formData.get("id") ?? ""), DEFAULT_COMPANY_ID, String(formData.get("lastDay") ?? ""), user);
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/settings/tax-rates");
  return { message: "Rate ended." };
}
