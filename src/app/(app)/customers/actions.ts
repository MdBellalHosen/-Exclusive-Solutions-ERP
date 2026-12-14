"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { isLedgerError } from "@/modules/ledger/errors";
import {
  createCustomer,
  setCustomerActive,
  updateCustomer,
  type CustomerInput,
} from "@/modules/parties/customers";

export type CustomerActionState = { error?: string; message?: string } | undefined;

function readForm(formData: FormData): CustomerInput {
  const text = (name: string) => String(formData.get(name) ?? "");
  return {
    companyId: DEFAULT_COMPANY_ID,
    name: text("name"),
    customerType: text("customerType"),
    code: text("code"),
    bin: text("bin"),
    tin: text("tin"),
    phone: text("phone"),
    email: text("email"),
    address: text("address"),
    contactPerson: text("contactPerson"),
    creditLimit: text("creditLimit"),
    withholdsVat: formData.get("withholdsVat") === "on",
    withholdsIncomeTax: formData.get("withholdsIncomeTax") === "on",
    notes: text("notes"),
  };
}

export async function saveCustomerAction(
  _prev: CustomerActionState,
  formData: FormData,
): Promise<CustomerActionState> {
  const user = await requireUser();
  const existingId = String(formData.get("id") ?? "");
  let id = existingId;
  try {
    if (existingId) await updateCustomer(prisma, existingId, readForm(formData), user);
    else ({ id } = await createCustomer(prisma, readForm(formData), user));
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/customers");
  if (!existingId) redirect(`/customers/${id}`);
  revalidatePath(`/customers/${id}`);
  return { message: "Saved." };
}

export async function setCustomerActiveAction(
  _prev: CustomerActionState,
  formData: FormData,
): Promise<CustomerActionState> {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  const active = formData.get("active") === "true";
  try {
    await setCustomerActive(prisma, id, DEFAULT_COMPANY_ID, active, user);
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/customers");
  revalidatePath(`/customers/${id}`);
  return { message: active ? "Reactivated." : "Deactivated. They no longer appear on new invoices." };
}
