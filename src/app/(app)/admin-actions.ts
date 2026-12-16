"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import {
  deleteUnusedAccount,
  deleteUnusedParty,
  reopenPostedBill,
  reopenPostedInvoice,
  reopenPostedVoucher,
} from "@/modules/admin/full-control";
import { clearAllEntries, isPurgeKind, purgeRecord, type PurgeKind } from "@/modules/admin/purge";
import { isLedgerError } from "@/modules/ledger/errors";

export type AdminActionState = { error?: string } | undefined;

/** Admin "Edit" on a posted voucher, invoice or bill: corrects it and opens a draft copy to change. */
export async function reopenPostedAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const user = await requireUser();
  const kind = String(formData.get("kind") ?? "");
  const id = String(formData.get("id") ?? "");
  const input = { date: String(formData.get("date") ?? ""), reason: String(formData.get("reason") ?? "") };

  let goTo: string;
  try {
    switch (kind) {
      case "voucher": {
        const { draftId } = await reopenPostedVoucher(prisma, id, DEFAULT_COMPANY_ID, user, input);
        goTo = `/vouchers/${draftId}/edit`;
        revalidatePath("/vouchers");
        break;
      }
      case "invoice": {
        const { draftId } = await reopenPostedInvoice(prisma, id, DEFAULT_COMPANY_ID, user, input);
        goTo = `/invoices/${draftId}/edit`;
        revalidatePath("/invoices");
        revalidatePath("/credit-notes");
        break;
      }
      case "bill": {
        const { draftId } = await reopenPostedBill(prisma, id, DEFAULT_COMPANY_ID, user, input);
        goTo = `/bills/${draftId}/edit`;
        revalidatePath("/bills");
        revalidatePath("/debit-notes");
        break;
      }
      default:
        return { error: "Unknown document." };
    }
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  redirect(goTo);
}

/** Admin "Delete" on a customer, supplier or account that was never used. */
export async function deleteRecordAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const user = await requireUser();
  const kind = String(formData.get("kind") ?? "");
  const id = String(formData.get("id") ?? "");

  let goTo: string;
  try {
    switch (kind) {
      case "customer":
      case "supplier":
      case "employee":
        await deleteUnusedParty(prisma, id, DEFAULT_COMPANY_ID, user);
        goTo = `/${kind}s`;
        break;
      case "account":
        await deleteUnusedAccount(prisma, id, DEFAULT_COMPANY_ID, user);
        goTo = "/settings/accounts";
        break;
      default:
        return { error: "Unknown record." };
    }
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath(goTo);
  redirect(goTo);
}

const LIST_PAGE: Record<PurgeKind, string> = {
  voucher: "/vouchers",
  invoice: "/invoices",
  bill: "/bills",
  credit_note: "/credit-notes",
  debit_note: "/debit-notes",
  expense_claim: "/expenses",
  project: "/projects",
  cheque: "/cheques",
  recurring_voucher: "/vouchers/recurring",
  recurring_invoice: "/invoices/recurring",
};

/** Admin "Delete": removes a record completely, posted or not, with everything that hangs off it. */
export async function purgeRecordAction(_prev: AdminActionState, formData: FormData): Promise<AdminActionState> {
  const user = await requireUser();
  const kind = String(formData.get("kind") ?? "");
  const id = String(formData.get("id") ?? "");
  const stay = formData.get("stay") === "1";
  if (!isPurgeKind(kind)) return { error: "Unknown record." };
  try {
    await purgeRecord(prisma, kind, id, DEFAULT_COMPANY_ID, user);
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/", "layout");
  if (stay) return undefined;
  redirect(LIST_PAGE[kind]);
}

export type ClearState = { error?: string; done?: string } | undefined;

/** Admin "Clear all entries": a fresh start, keeping the company, accounts, tax rates and users. */
export async function clearAllEntriesAction(_prev: ClearState, formData: FormData): Promise<ClearState> {
  const user = await requireUser();
  try {
    const { vouchers } = await clearAllEntries(
      prisma,
      DEFAULT_COMPANY_ID,
      user,
      { parties: formData.get("parties") === "on", projects: formData.get("projects") === "on" },
      String(formData.get("confirm") ?? ""),
    );
    revalidatePath("/", "layout");
    return { done: `All entries were cleared (${vouchers} vouchers removed). You can start entering again.` };
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
}
