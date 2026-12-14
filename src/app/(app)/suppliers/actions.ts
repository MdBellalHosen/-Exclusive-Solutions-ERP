"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { isLedgerError } from "@/modules/ledger/errors";
import { createSupplier, setSupplierActive, updateSupplier, type SupplierInput } from "@/modules/parties/suppliers";

export type SupplierActionState = { error?: string; message?: string } | undefined;

function readForm(formData: FormData): SupplierInput {
  const text = (name: string) => String(formData.get(name) ?? "");
  return {
    companyId: DEFAULT_COMPANY_ID,
    name: text("name"),
    code: text("code"),
    isForeign: formData.get("isForeign") === "on",
    currency: text("currency"),
    bin: text("bin"),
    tin: text("tin"),
    phone: text("phone"),
    email: text("email"),
    address: text("address"),
    contactPerson: text("contactPerson"),
    bankDetails: text("bankDetails"),
    vdsRateCode: text("vdsRateCode"),
    tdsRateCode: text("tdsRateCode"),
    notes: text("notes"),
  };
}

export async function saveSupplierAction(_prev: SupplierActionState, formData: FormData): Promise<SupplierActionState> {
  const user = await requireUser();
  const existingId = String(formData.get("id") ?? "");
  let id = existingId;
  try {
    if (existingId) await updateSupplier(prisma, existingId, readForm(formData), user);
    else ({ id } = await createSupplier(prisma, readForm(formData), user));
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/suppliers");
  if (!existingId) redirect(`/suppliers/${id}`);
  revalidatePath(`/suppliers/${id}`);
  return { message: "Saved." };
}

export async function setSupplierActiveAction(
  _prev: SupplierActionState,
  formData: FormData,
): Promise<SupplierActionState> {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  const active = formData.get("active") === "true";
  try {
    await setSupplierActive(prisma, id, DEFAULT_COMPANY_ID, active, user);
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/suppliers");
  revalidatePath(`/suppliers/${id}`);
  return { message: active ? "Reactivated." : "Deactivated. They no longer appear on new bills." };
}
