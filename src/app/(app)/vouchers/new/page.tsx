import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { toBusinessDate } from "@/lib/fiscal-year";
import { requirePermission } from "@/lib/session";
import { loadVoucherFormOptions } from "../form-data";
import { VoucherForm } from "../voucher-form";

export const metadata: Metadata = { title: "New voucher" };

export default async function NewVoucherPage() {
  await requirePermission("documents.draft");
  const options = await loadVoucherFormOptions(DEFAULT_COMPANY_ID);

  return (
    <div className="space-y-6">
      <header>
        <Link href="/vouchers" className="text-sm text-slate-600 underline">
          ← Vouchers
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">New voucher</h1>
        <p className="mt-1 text-sm text-slate-600">
          It is saved as a draft. It gets its number when it is posted.
        </p>
      </header>
      <VoucherForm {...options} today={toBusinessDate()} />
    </div>
  );
}
