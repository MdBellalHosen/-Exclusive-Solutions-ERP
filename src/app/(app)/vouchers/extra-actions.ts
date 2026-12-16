"use server";

import { revalidatePath } from "next/cache";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { requireUser } from "@/lib/session";
import { attachToVoucher } from "@/modules/expenses/attachments";
import { isLedgerError } from "@/modules/ledger/errors";
import { createRecurringFromVoucher, generateDueVouchers, setRecurringActive } from "@/modules/ledger/recurring";

export type ExtraState = { error?: string; message?: string } | undefined;

async function run(work: () => Promise<string>, paths: string[]): Promise<ExtraState> {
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

export async function attachAction(_prev: ExtraState, formData: FormData): Promise<ExtraState> {
  const user = await requireUser();
  const voucherId = String(formData.get("voucherId") ?? "");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a photo or PDF." };
  return run(async () => {
    await attachToVoucher(prisma, { companyId: DEFAULT_COMPANY_ID, voucherId, file: { name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) } }, user);
    return "Attached.";
  }, [`/vouchers/${voucherId}`]);
}

export async function repeatAction(_prev: ExtraState, formData: FormData): Promise<ExtraState> {
  const user = await requireUser();
  const voucherId = String(formData.get("voucherId") ?? "");
  return run(async () => {
    const { nextDate } = await createRecurringFromVoucher(
      prisma,
      {
        companyId: DEFAULT_COMPANY_ID,
        voucherId,
        name: String(formData.get("name") ?? ""),
        dayOfMonth: Number(formData.get("dayOfMonth")),
        startDate: String(formData.get("startDate") ?? ""),
        endDate: String(formData.get("endDate") ?? ""),
      },
      user,
    );
    return `Set up. The first draft is made on ${nextDate}.`;
  }, ["/vouchers/recurring"]);
}

export async function recurringAction(_prev: ExtraState, formData: FormData): Promise<ExtraState> {
  const user = await requireUser();
  const intent = String(formData.get("intent") ?? "");
  return run(async () => {
    if (intent === "generate") {
      const result = await generateDueVouchers(prisma, DEFAULT_COMPANY_ID, toBusinessDate(), user);
      const made = `${result.created.length} draft${result.created.length === 1 ? "" : "s"} made`;
      return result.failed.length ? `${made}; not made: ${result.failed.map((f) => `${f.template} (${f.message})`).join("; ")}` : `${made}.`;
    }
    await setRecurringActive(prisma, String(formData.get("id") ?? ""), DEFAULT_COMPANY_ID, intent === "resume", user);
    return intent === "resume" ? "Resumed." : "Paused.";
  }, ["/vouchers/recurring", "/vouchers", "/"]);
}
