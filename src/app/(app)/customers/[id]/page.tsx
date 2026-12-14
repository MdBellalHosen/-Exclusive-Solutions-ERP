import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { fromPaisa, toPaisa } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { getCustomer } from "@/modules/parties/customers";
import { CustomerActiveToggle, CustomerForm } from "../customer-form";

export const metadata: Metadata = { title: "Customer" };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { id } = await params;
  const customer = await getCustomer(prisma, DEFAULT_COMPANY_ID, id);
  if (!customer) notFound();
  const canEdit = can(user.roles, "documents.draft");

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/customers" className="text-sm text-slate-600 underline">
            ← Customers
          </Link>
          <h1 className="mt-2 text-2xl font-semibold">
            {customer.name}
            {!customer.active && <span className="ml-2 text-base font-normal text-slate-500">(inactive)</span>}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          {canEdit && customer.active && (
            <Link
              href={`/invoices/new?customer=${customer.id}`}
              className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
            >
              New invoice
            </Link>
          )}
          {canEdit && <CustomerActiveToggle id={customer.id} active={customer.active} />}
        </div>
      </header>

      <CustomerForm
        canEdit={canEdit}
        initial={{
          id: customer.id,
          name: customer.name,
          customerType: customer.customerType ?? "COMMERCIAL",
          code: customer.code ?? "",
          bin: customer.bin ?? "",
          tin: customer.tin ?? "",
          phone: customer.phone ?? "",
          email: customer.email ?? "",
          address: customer.address ?? "",
          contactPerson: customer.contactPerson ?? "",
          creditLimit: customer.creditLimit ? fromPaisa(toPaisa(customer.creditLimit.toString())) : "",
          withholdsVat: customer.withholdsVat,
          withholdsIncomeTax: customer.withholdsIncomeTax,
          notes: customer.notes ?? "",
        }}
      />
    </div>
  );
}
