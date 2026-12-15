"use server";

import { revalidatePath } from "next/cache";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import {
  autoMatch,
  bookBankLine,
  clearWithoutStatement,
  completeReconciliation,
  importStatement,
  matchLine,
  unmatchLine,
} from "@/modules/banking/reconciliation";
import { isLedgerError } from "@/modules/ledger/errors";

export type ReconcileActionState = { error?: string; message?: string } | undefined;

const MAX_FILE_BYTES = 2 * 1024 * 1024;

export async function reconcileAction(_prev: ReconcileActionState, formData: FormData): Promise<ReconcileActionState> {
  const user = await requireUser();
  const accountId = String(formData.get("accountId") ?? "");
  const intent = String(formData.get("intent") ?? "");
  const text = (name: string) => String(formData.get(name) ?? "");
  let message: string;
  try {
    switch (intent) {
      case "import": {
        const file = formData.get("file");
        let csv = text("csv");
        if (file instanceof File && file.size > 0) {
          if (file.size > MAX_FILE_BYTES) return { error: "The file is larger than 2 MB. Split the statement by month." };
          if (/\.xlsx?$/i.test(file.name)) return { error: "Save the Excel statement as CSV (File → Save As → CSV) and upload that." };
          csv = await file.text();
        }
        if (!csv.trim()) return { error: "Choose the statement file, or paste it." };
        const result = await importStatement(prisma, DEFAULT_COMPANY_ID, accountId, csv, user);
        const auto = await autoMatch(prisma, DEFAULT_COMPANY_ID, accountId, user);
        message = `${result.imported} line(s) imported, ${result.skipped} already there, ${auto.matched} matched automatically.`;
        if (result.errors.length) message += ` ${result.errors.length} line(s) could not be read: ${result.errors.slice(0, 3).join(" ")}`;
        break;
      }
      case "auto":
        message = `${(await autoMatch(prisma, DEFAULT_COMPANY_ID, accountId, user)).matched} line(s) matched.`;
        break;
      case "match":
        await matchLine(prisma, DEFAULT_COMPANY_ID, text("lineId"), text("entryId"), user);
        message = "Matched.";
        break;
      case "unmatch":
        await unmatchLine(prisma, DEFAULT_COMPANY_ID, text("lineId"), user);
        message = "Unmatched.";
        break;
      case "book": {
        const booked = await bookBankLine(prisma, DEFAULT_COMPANY_ID, text("lineId"), { accountId: text("bookAccountId") }, user);
        message = `Booked as ${booked.number} and matched.`;
        break;
      }
      case "clear":
        await clearWithoutStatement(prisma, DEFAULT_COMPANY_ID, text("entryId"), user);
        message = "Marked as cleared earlier.";
        break;
      case "complete":
        await completeReconciliation(prisma, DEFAULT_COMPANY_ID, accountId, text("statementDate"), text("statementBalance"), user);
        message = "Reconciliation completed and saved.";
        break;
      default:
        return { error: "Unknown action." };
    }
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath(`/banking/${accountId}/reconcile`);
  revalidatePath(`/banking/${accountId}`);
  return { message };
}
