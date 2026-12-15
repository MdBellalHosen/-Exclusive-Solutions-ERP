"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { isLedgerError } from "@/modules/ledger/errors";
import { paySupplier, type PaymentAllocationInput } from "@/modules/purchases/payments";

export type PaymentActionState = { error?: string } | undefined;

export async function paySupplierAction(_prev: PaymentActionState, formData: FormData): Promise<PaymentActionState> {
  const user = await requireUser();
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(String(formData.get("payload") ?? "")) as Record<string, unknown>;
  } catch {
    return { error: "The form could not be read. Reload and try again." };
  }
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const rows = Array.isArray(payload.allocations) ? payload.allocations.slice(0, 200) : [];
  const allocations: PaymentAllocationInput[] = rows
    .map((row) => {
      const r = (row ?? {}) as Record<string, unknown>;
      return { billId: text(r.billId), amount: text(r.amount), vds: text(r.vds), tds: text(r.tds) };
    })
    .filter((row) => row.billId && row.amount);

  let voucherId: string;
  try {
    ({ voucherId } = await paySupplier(
      prisma,
      {
        companyId: DEFAULT_COMPANY_ID,
        supplierId: text(payload.supplierId),
        date: text(payload.date),
        paidFromAccountId: text(payload.paidFromAccountId),
        fxRate: text(payload.fxRate),
        reference: text(payload.reference),
        narration: text(payload.narration),
        advance: text(payload.advance),
        advanceAccountId: text(payload.advanceAccountId),
        charges: text(payload.charges),
        cheque: { number: text(payload.chequeNo), bankName: text(payload.chequeBank), date: text(payload.chequeDate) },
        allocations,
      },
      user,
    ));
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/payments");
  revalidatePath("/bills");
  redirect(`/vouchers/${voucherId}`);
}
