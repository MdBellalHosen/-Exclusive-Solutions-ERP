"use server";

import { revalidatePath } from "next/cache";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { isLedgerError } from "@/modules/ledger/errors";
import { createUser, resetPassword, setUserActive, setUserRoles } from "@/modules/users/service";

export type UserActionState =
  | { error?: string; message?: string; temporaryPassword?: string; forName?: string }
  | undefined;

function field(formData: FormData, name: string): string {
  return String(formData.get(name) ?? "").trim();
}

export async function addUserAction(_prev: UserActionState, formData: FormData): Promise<UserActionState> {
  const actor = await requireUser();
  const name = field(formData, "name");
  try {
    const { temporaryPassword } = await createUser(
      prisma,
      { companyId: DEFAULT_COMPANY_ID, name, email: field(formData, "email"), role: field(formData, "role") },
      actor,
    );
    revalidatePath("/settings/users");
    return { message: `${name} can now sign in.`, temporaryPassword, forName: name };
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
}

export async function userAction(_prev: UserActionState, formData: FormData): Promise<UserActionState> {
  const actor = await requireUser();
  const userId = field(formData, "userId");
  const name = field(formData, "name");
  const intent = field(formData, "intent");

  try {
    if (intent === "roles") {
      await setUserRoles(prisma, userId, DEFAULT_COMPANY_ID, formData.getAll("roles").map(String), actor);
      revalidatePath("/settings/users");
      return { message: "Roles saved." };
    }
    if (intent === "deactivate" || intent === "reactivate") {
      await setUserActive(prisma, userId, DEFAULT_COMPANY_ID, intent === "reactivate", actor);
      revalidatePath("/settings/users");
      return { message: intent === "reactivate" ? "Reactivated." : "Deactivated and signed out." };
    }
    if (intent === "reset-password") {
      const { temporaryPassword } = await resetPassword(prisma, userId, DEFAULT_COMPANY_ID, actor);
      return { message: "Password reset and signed out everywhere.", temporaryPassword, forName: name };
    }
    return { error: "Unknown action." };
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
}
