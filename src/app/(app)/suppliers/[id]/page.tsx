import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { getSupplier } from "@/modules/parties/suppliers";
import { supplierRateOptions } from "../rate-options";
import { SupplierActiveToggle, SupplierForm } from "../supplier-form";

export const metadata: Metadata = { title: "Supplier" };

export default async function SupplierPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { id } = await params;
  const supplier = await getSupplier(prisma, DEFAULT_COMPANY_ID, id);
  if (!supplier) notFound();
  const canEdit = can(user.roles, "documents.draft");
  const rates = await supplierRateOptions(DEFAULT_COMPANY_ID);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/suppliers" className="text-sm text-slate-600 underline">
            ← Suppliers
          </Link>
          <h1 className="mt-2 text-2xl font-semibold">
            {supplier.name}
            {!supplier.active && <span className="ml-2 text-base font-normal text-slate-500">(inactive)</span>}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {supplier.isForeign ? `Foreign supplier, paid in ${supplier.currency}` : "Local supplier, paid in BDT"}
          </p>
        </div>
        {canEdit && <SupplierActiveToggle id={supplier.id} active={supplier.active} />}
      </header>

      <SupplierForm
        canEdit={canEdit}
        vdsRates={rates.vdsRates}
        tdsRates={rates.tdsRates}
        initial={{
          id: supplier.id,
          name: supplier.name,
          code: supplier.code ?? "",
          isForeign: supplier.isForeign,
          currency: supplier.currency,
          bin: supplier.bin ?? "",
          tin: supplier.tin ?? "",
          phone: supplier.phone ?? "",
          email: supplier.email ?? "",
          address: supplier.address ?? "",
          contactPerson: supplier.contactPerson ?? "",
          bankDetails: supplier.bankDetails ?? "",
          vdsRateCode: supplier.vdsRateCode ?? "",
          tdsRateCode: supplier.tdsRateCode ?? "",
          notes: supplier.notes ?? "",
        }}
      />
    </div>
  );
}
