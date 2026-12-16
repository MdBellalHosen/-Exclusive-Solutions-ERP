"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { decideClaim, submitClaim } from "@/modules/expenses/claims";
import { isLedgerError } from "@/modules/ledger/errors";

export type ClaimActionState = { error?: string; message?: string } | undefined;

export async function submitClaimAction(_prev: ClaimActionState, formData: FormData): Promise<ClaimActionState> {
  const user = await requireUser();
  const text = (name: string) => String(formData.get(name) ?? "");
  const photo = formData.get("receipt");
  let id: string;
  try {
    const receipt =
      photo instanceof File && photo.size > 0
        ? { name: photo.name, type: photo.type, bytes: new Uint8Array(await photo.arrayBuffer()) }
        : null;
    ({ id } = await submitClaim(
      prisma,
      {
        companyId: DEFAULT_COMPANY_ID,
        date: text("date"),
        amount: text("amount"),
        expenseAccountId: text("expenseAccountId"),
        projectId: text("projectId"),
        description: text("description"),
        paidFrom: text("paidFrom"),
        employeeId: text("employeeId"),
      },
      user,
      receipt,
    ));
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/expenses");
  redirect(`/expenses/${id}?submitted=1`);
}

export async function decideClaimAction(_prev: ClaimActionState, formData: FormData): Promise<ClaimActionState> {
  const user = await requireUser();
  const id = String(formData.get("id") ?? "");
  const approve = formData.get("intent") === "approve";
  let message: string;
  try {
    const result = await decideClaim(
      prisma,
      id,
      DEFAULT_COMPANY_ID,
      { approve, reason: String(formData.get("reason") ?? "") },
      user,
    );
    message =
      result.status === "REJECTED"
        ? "Claim rejected."
        : result.status === "PAID"
          ? `Approved and posted as ${result.voucherNumber}.`
          : result.status === "APPROVED"
            ? "Approved. It is above the approval limit, so an Admin posts it."
            : "Approved for the project. The accounts team reviews it next.";
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/expenses");
  revalidatePath(`/expenses/${id}`);
  return { message };
}
