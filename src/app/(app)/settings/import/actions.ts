"use server";

import { revalidatePath } from "next/cache";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { isImportKind } from "@/lib/import-templates";
import { requireUser } from "@/lib/session";
import { isLedgerError } from "@/modules/ledger/errors";
import { importCsv, type RowResult } from "@/modules/setup/imports";

export type ImportState =
  | { error?: string; mode?: "check" | "import"; results?: RowResult[]; counts?: Record<RowResult["outcome"], number> }
  | undefined;

const MAX_BYTES = 2 * 1024 * 1024;

export async function importAction(_prev: ImportState, formData: FormData): Promise<ImportState> {
  const user = await requireUser();
  const kind = String(formData.get("kind") ?? "");
  const mode = formData.get("mode") === "import" ? "import" : "check";
  const file = formData.get("file");
  if (!isImportKind(kind)) return { error: "Choose what to import." };
  if (!(file instanceof File) || file.size === 0) return { error: "Choose the CSV file." };
  if (file.size > MAX_BYTES) return { error: "The file is larger than 2 MB. Split it into smaller files." };
  if (/\.xlsx?$/i.test(file.name)) return { error: "Save the sheet as CSV (File → Save as → CSV UTF-8) and choose that file." };
  try {
    const result = await importCsv(
      prisma,
      { companyId: DEFAULT_COMPANY_ID, kind, text: await file.text(), goLiveDate: String(formData.get("goLiveDate") ?? ""), mode },
      user,
    );
    if (mode === "import") {
      for (const path of ["/customers", "/suppliers", "/employees", "/settings/opening-balances"]) revalidatePath(path);
    }
    return { mode, ...result };
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
}
