import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { requirePermission } from "@/lib/session";
import { supplierRateOptions } from "../rate-options";
import { SupplierForm } from "../supplier-form";

export const metadata: Metadata = { title: "New supplier" };

export default async function NewSupplierPage() {
  await requirePermission("documents.draft");
  const rates = await supplierRateOptions(DEFAULT_COMPANY_ID);
  return (
    <div className="space-y-6">
      <header>
        <Link href="/suppliers" className="text-sm text-slate-600 underline">
          ← Suppliers
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">New supplier</h1>
      </header>
      <SupplierForm canEdit vdsRates={rates.vdsRates} tdsRates={rates.tdsRates} />
    </div>
  );
}
