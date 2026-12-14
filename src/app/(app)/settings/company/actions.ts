"use server";

import { revalidatePath } from "next/cache";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { isLedgerError } from "@/modules/ledger/errors";
import { updateCompanyDetails } from "@/modules/setup/company";

export type CompanyActionState = { error?: string; message?: string } | undefined;

export async function saveCompanyAction(
  _prev: CompanyActionState,
  formData: FormData,
): Promise<CompanyActionState> {
  const user = await requireUser();
  const text = (name: string) => String(formData.get(name) ?? "");
  try {
    await updateCompanyDetails(
      prisma,
      DEFAULT_COMPANY_ID,
      {
        name: text("name"),
        bin: text("bin"),
        tin: text("tin"),
        address: text("address"),
        phone: text("phone"),
        email: text("email"),
      },
      user,
    );
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/settings/company");
  return { message: "Saved." };
}
