"use server";

import type { BooksCheckKind } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { isLedgerError } from "@/modules/ledger/errors";
import { compareWithOldBooks, signOffGoLive, type CheckResult } from "@/modules/setup/go-live";

export type CompareState = { error?: string; id?: string; matched?: number; differences?: number; result?: CheckResult } | undefined;
export type SignState = { error?: string; message?: string } | undefined;

const KINDS: BooksCheckKind[] = ["TRIAL_BALANCE", "CUSTOMERS", "SUPPLIERS"];

export async function compareAction(_prev: CompareState, formData: FormData): Promise<CompareState> {
  const user = await requireUser();
  const kind = String(formData.get("kind") ?? "") as BooksCheckKind;
  const file = formData.get("file");
  if (!KINDS.includes(kind)) return { error: "Choose what to compare." };
  if (!(file instanceof File) || file.size === 0) return { error: "Choose the CSV file from the old system." };
  if (file.size > 2 * 1024 * 1024) return { error: "The file is larger than 2 MB." };
  if (/\.xlsx?$/i.test(file.name)) return { error: "Save the sheet as CSV (File → Save as → CSV UTF-8) and choose that file." };
  try {
    const result = await compareWithOldBooks(
      prisma,
      {
        companyId: DEFAULT_COMPANY_ID,
        kind,
        asOf: String(formData.get("asOf") ?? ""),
        openingOnly: formData.get("openingOnly") === "1",
        fileName: file.name,
        text: await file.text(),
      },
      user,
    );
    revalidatePath("/go-live");
    return result;
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
}

export async function signOffAction(_prev: SignState, formData: FormData): Promise<SignState> {
  const user = await requireUser();
  try {
    await signOffGoLive(prisma, DEFAULT_COMPANY_ID, String(formData.get("note") ?? ""), user);
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/go-live");
  return { message: "Signed off. Thank you." };
}
