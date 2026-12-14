import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { fromPaisa, toPaisa } from "@/lib/money";
import { requirePermission } from "@/lib/session";
import type { VoucherFormValues } from "@/lib/voucher-form";
import { getVoucher } from "@/modules/ledger/queries";
import { MANUAL_VOUCHER_TYPES, type ManualVoucherType } from "@/modules/ledger/types";
import { loadVoucherFormOptions } from "../../form-data";
import { VoucherForm } from "../../voucher-form";

export const metadata: Metadata = { title: "Edit voucher" };

function amountField(value: { toString(): string }): string {
  const paisa = toPaisa(value.toString());
  return paisa === 0n ? "" : fromPaisa(paisa);
}

export default async function EditVoucherPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("documents.draft");
  const { id } = await params;
  const voucher = await getVoucher(prisma, DEFAULT_COMPANY_ID, id);
  if (!voucher) notFound();
  if (voucher.status !== "DRAFT") redirect(`/vouchers/${id}`);

  const type = (MANUAL_VOUCHER_TYPES as readonly string[]).includes(voucher.type)
    ? (voucher.type as ManualVoucherType)
    : "JOURNAL";
  const initial: VoucherFormValues = {
    type,
    date: fromDbDate(voucher.date),
    narration: voucher.narration ?? "",
    reference: voucher.reference ?? "",
    lines: voucher.lines.map((line) => ({
      accountId: line.accountId,
      debit: amountField(line.debit),
      credit: amountField(line.credit),
      partyId: line.partyId ?? "",
      projectId: line.projectId ?? "",
      narration: line.narration ?? "",
    })),
  };
  const options = await loadVoucherFormOptions(DEFAULT_COMPANY_ID);

  return (
    <div className="space-y-6">
      <header>
        <Link href={`/vouchers/${id}`} className="text-sm text-slate-600 underline">
          ← Back to the voucher
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">Edit draft voucher</h1>
      </header>
      <VoucherForm {...options} today={toBusinessDate()} voucherId={id} initial={initial} />
    </div>
  );
}
