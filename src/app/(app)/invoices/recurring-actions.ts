"use server";

import { revalidatePath } from "next/cache";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { requireUser } from "@/lib/session";
import { isLedgerError } from "@/modules/ledger/errors";
import { createRecurringFromInvoice, generateDueInvoices, setRecurringInvoiceActive } from "@/modules/sales/recurring-invoices";

export type ContractState = { error?: string; message?: string } | undefined;

async function run(work: () => Promise<string>, paths: string[]): Promise<ContractState> {
  let message: string;
  try {
    message = await work();
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  for (const path of paths) revalidatePath(path);
  return { message };
}

export async function repeatInvoiceAction(_prev: ContractState, formData: FormData): Promise<ContractState> {
  const user = await requireUser();
  const invoiceId = String(formData.get("invoiceId") ?? "");
  return run(async () => {
    const { nextDate } = await createRecurringFromInvoice(
      prisma,
      {
        companyId: DEFAULT_COMPANY_ID,
        invoiceId,
        name: String(formData.get("name") ?? ""),
        everyMonths: Number(formData.get("everyMonths")),
        dayOfMonth: Number(formData.get("dayOfMonth")),
        startDate: String(formData.get("startDate") ?? ""),
        endDate: String(formData.get("endDate") ?? ""),
      },
      user,
    );
    return `Set up. The first draft invoice is made on ${nextDate}.`;
  }, ["/invoices/recurring"]);
}

export async function contractAction(_prev: ContractState, formData: FormData): Promise<ContractState> {
  const user = await requireUser();
  const intent = String(formData.get("intent") ?? "");
  return run(async () => {
    if (intent === "generate") {
      const result = await generateDueInvoices(prisma, DEFAULT_COMPANY_ID, toBusinessDate(), user);
      const made = `${result.created.length} draft invoice${result.created.length === 1 ? "" : "s"} made`;
      return result.failed.length ? `${made}; not made: ${result.failed.map((f) => `${f.template} (${f.message})`).join("; ")}` : `${made}.`;
    }
    await setRecurringInvoiceActive(prisma, String(formData.get("id") ?? ""), DEFAULT_COMPANY_ID, intent === "resume", user);
    return intent === "resume" ? "Resumed." : "Paused.";
  }, ["/invoices/recurring", "/invoices", "/"]);
}
