"use server";

import { revalidatePath } from "next/cache";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { isLedgerError } from "@/modules/ledger/errors";
import {
  recordOpeningAdvance,
  recordOpeningBill,
  recordOpeningInvoice,
  removeOpeningEntry,
  type AdvanceKind,
} from "@/modules/setup/opening-documents";

export type OpeningActionState = { error?: string; message?: string } | undefined;

const text = (formData: FormData, name: string) => String(formData.get(name) ?? "");

async function run(work: () => Promise<string>): Promise<OpeningActionState> {
  let message: string;
  try {
    message = await work();
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/settings/opening-balances");
  return { message };
}

export async function openingInvoiceAction(_prev: OpeningActionState, formData: FormData): Promise<OpeningActionState> {
  const user = await requireUser();
  return run(async () => {
    const { number } = await recordOpeningInvoice(
      prisma,
      {
        companyId: DEFAULT_COMPANY_ID,
        goLiveDate: text(formData, "goLiveDate"),
        customerId: text(formData, "customerId"),
        number: text(formData, "number"),
        date: text(formData, "date"),
        dueDate: text(formData, "dueDate"),
        amount: text(formData, "amount"),
        retention: text(formData, "retention"),
        projectId: text(formData, "projectId"),
      },
      user,
    );
    return `Brought forward as ${number}.`;
  });
}

export async function openingBillAction(_prev: OpeningActionState, formData: FormData): Promise<OpeningActionState> {
  const user = await requireUser();
  return run(async () => {
    const { number } = await recordOpeningBill(
      prisma,
      {
        companyId: DEFAULT_COMPANY_ID,
        goLiveDate: text(formData, "goLiveDate"),
        supplierId: text(formData, "supplierId"),
        number: text(formData, "number"),
        date: text(formData, "date"),
        dueDate: text(formData, "dueDate"),
        amount: text(formData, "amount"),
        foreignAmount: text(formData, "foreignAmount"),
        fxRate: text(formData, "fxRate"),
        projectId: text(formData, "projectId"),
      },
      user,
    );
    return `Brought forward as ${number}.`;
  });
}

export async function openingAdvanceAction(_prev: OpeningActionState, formData: FormData): Promise<OpeningActionState> {
  const user = await requireUser();
  return run(async () => {
    await recordOpeningAdvance(
      prisma,
      {
        companyId: DEFAULT_COMPANY_ID,
        goLiveDate: text(formData, "goLiveDate"),
        kind: text(formData, "kind") as AdvanceKind,
        partyId: text(formData, "partyId"),
        amount: text(formData, "amount"),
        note: text(formData, "note"),
      },
      user,
    );
    return "Advance brought forward.";
  });
}

export async function removeOpeningAction(_prev: OpeningActionState, formData: FormData): Promise<OpeningActionState> {
  const user = await requireUser();
  return run(async () => {
    await removeOpeningEntry(prisma, text(formData, "voucherId"), DEFAULT_COMPANY_ID, user);
    return "Removed.";
  });
}
