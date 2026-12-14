import type { Metadata } from "next";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requirePermission } from "@/lib/session";
import { CompanyForm } from "./company-form";

export const metadata: Metadata = { title: "Company details" };

export default async function CompanyPage() {
  await requirePermission("settings.manage");
  const company = await prisma.company.findUniqueOrThrow({ where: { id: DEFAULT_COMPANY_ID } });

  return (
    <div className="max-w-3xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Company details</h1>
        <p className="mt-1 text-sm text-slate-600">
          Printed on every Mushak 6.3 tax invoice. The seller&apos;s name, address and BIN are required there.
        </p>
      </header>
      {!company.bin && (
        <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          The company BIN is not set yet. Add it before issuing tax invoices.
        </p>
      )}
      <CompanyForm
        initial={{
          name: company.name,
          bin: company.bin ?? "",
          tin: company.tin ?? "",
          address: company.address ?? "",
          phone: company.phone ?? "",
          email: company.email ?? "",
        }}
      />
    </div>
  );
}
