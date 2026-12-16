"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { createEmployee, moveAdvance, updateEmployee } from "@/modules/expenses/employees";
import { isLedgerError } from "@/modules/ledger/errors";

export type EmployeeActionState = { error?: string; message?: string } | undefined;

const text = (formData: FormData, name: string) => String(formData.get(name) ?? "");

export async function createEmployeeAction(_prev: EmployeeActionState, formData: FormData): Promise<EmployeeActionState> {
  const user = await requireUser();
  let id: string;
  try {
    ({ id } = await createEmployee(
      prisma,
      { companyId: DEFAULT_COMPANY_ID, name: text(formData, "name"), phone: text(formData, "phone"), userId: text(formData, "userId") },
      user,
    ));
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/employees");
  redirect(`/employees/${id}`);
}

export async function updateEmployeeAction(_prev: EmployeeActionState, formData: FormData): Promise<EmployeeActionState> {
  const user = await requireUser();
  const id = text(formData, "id");
  try {
    await updateEmployee(
      prisma,
      id,
      {
        companyId: DEFAULT_COMPANY_ID,
        name: text(formData, "name"),
        phone: text(formData, "phone"),
        userId: text(formData, "userId"),
        active: formData.get("active") === "on",
      },
      user,
    );
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/employees");
  revalidatePath(`/employees/${id}`);
  return { message: "Saved." };
}

export async function moveAdvanceAction(_prev: EmployeeActionState, formData: FormData): Promise<EmployeeActionState> {
  const user = await requireUser();
  const employeeId = text(formData, "employeeId");
  let message: string;
  try {
    const result = await moveAdvance(
      prisma,
      {
        companyId: DEFAULT_COMPANY_ID,
        employeeId,
        date: text(formData, "date"),
        amount: text(formData, "amount"),
        accountId: text(formData, "accountId"),
        direction: text(formData, "direction") === "RETURN" ? "RETURN" : "GIVE",
        reference: text(formData, "reference"),
      },
      user,
    );
    message =
      result.status === "POSTED"
        ? `Posted as ${result.number}.`
        : "Saved and sent for approval; it counts once it is posted.";
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/employees");
  revalidatePath(`/employees/${employeeId}`);
  return { message };
}
