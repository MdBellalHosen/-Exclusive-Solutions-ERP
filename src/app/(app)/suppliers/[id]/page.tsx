import type { Metadata } from "next";
import { AdminDelete } from "@/components/admin-controls";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { formatTaka } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { getSupplier } from "@/modules/parties/suppliers";
import { supplierBalances } from "@/modules/purchases/payables";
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
  const [rates, bills, balances] = await Promise.all([
    supplierRateOptions(DEFAULT_COMPANY_ID),
    prisma.bill.findMany({
      where: { companyId: DEFAULT_COMPANY_ID, supplierId: supplier.id },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: 10,
    }),
    supplierBalances(prisma, DEFAULT_COMPANY_ID, supplier.id),
  ]);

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
        <div className="flex flex-wrap items-center gap-4">
          <Link href={`/suppliers/${supplier.id}/statement`} className="text-sm text-slate-600 underline">
            Statement
          </Link>
          {canEdit && (
            <Link
              href={`/payments/new?supplier=${supplier.id}`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Pay supplier
            </Link>
          )}
          {canEdit && supplier.active && (
            <Link
              href={`/bills/new?supplier=${supplier.id}`}
              className="rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
            >
              New bill
            </Link>
          )}
          {canEdit && <SupplierActiveToggle id={supplier.id} active={supplier.active} />}
          {user.roles.includes("ADMIN") && <AdminDelete kind="supplier" id={supplier.id} name={supplier.name} />}
        </div>
      </header>

      <section aria-label="Balances" className="grid gap-4 sm:grid-cols-3">
        {[
          { label: "We owe", value: balances.payable, note: "Posted bills less payments" },
          { label: "Advances paid", value: balances.advances, note: "To set off against bills" },
          { label: "LC margin", value: balances.lcMargin, note: "Held by the bank for this supplier's LCs" },
        ].map((card) => (
          <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-sm text-slate-600">{card.label}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">{formatTaka(card.value)}</p>
            <p className="text-xs text-slate-500">{card.note}</p>
          </div>
        ))}
      </section>

      {bills.length > 0 && (
        <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <h2 className="border-b border-slate-200 px-4 py-2 text-sm font-semibold">Recent bills</h2>
          <table className="w-full min-w-[560px] text-sm">
            <tbody className="divide-y divide-slate-100">
              {bills.map((bill) => (
                <tr key={bill.id}>
                  <td className="px-4 py-2 font-medium">
                    <Link href={`/bills/${bill.id}`} className="text-brand-700 hover:underline">
                      {bill.status === "POSTED" ? bill.number : bill.status === "DRAFT" ? "Draft" : "Cancelled"}
                    </Link>
                  </td>
                  <td className="px-4 py-2 tabular-nums">{formatDate(fromDbDate(bill.date))}</td>
                  <td className="px-4 py-2">{bill.supplierInvoiceNo ?? ""}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatTaka(bill.total.toString())}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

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
