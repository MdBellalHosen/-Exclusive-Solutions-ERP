import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { CUSTOMER_TYPE_LABELS } from "@/lib/labels";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { listCustomers } from "@/modules/parties/customers";

export const metadata: Metadata = { title: "Customers" };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { q } = await searchParams;
  const customers = await listCustomers(prisma, DEFAULT_COMPANY_ID, { search: q });

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Customers</h1>
          <p className="mt-1 text-sm text-slate-600">
            Homes, businesses, factories and government buyers. Their BIN and address go on every tax invoice.
          </p>
        </div>
        {can(user.roles, "documents.draft") && (
          <Link
            href="/customers/new"
            className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
          >
            New customer
          </Link>
        )}
      </header>

      <form className="flex max-w-md gap-2" role="search">
        <input
          name="q"
          defaultValue={q}
          placeholder="Search by name, code or phone"
          aria-label="Search customers"
          className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        <button type="submit" className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm">
          Search
        </button>
      </form>

      {customers.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-600">
          {q ? "No customers match that search." : "No customers yet."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2">Name</th>
                <th className="px-4 py-2">Type</th>
                <th className="px-4 py-2">Phone</th>
                <th className="px-4 py-2">BIN</th>
                <th className="px-4 py-2">Deducts at source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {customers.map((customer) => (
                <tr key={customer.id} className={customer.active ? "hover:bg-slate-50" : "text-slate-400"}>
                  <td className="px-4 py-2 font-medium">
                    <Link href={`/customers/${customer.id}`} className="text-brand-700 hover:underline">
                      {customer.name}
                    </Link>
                    {customer.code && <span className="ml-2 text-xs text-slate-500">{customer.code}</span>}
                    {!customer.active && <span className="ml-2 text-xs">(inactive)</span>}
                  </td>
                  <td className="px-4 py-2">{customer.customerType ? CUSTOMER_TYPE_LABELS[customer.customerType] : ""}</td>
                  <td className="px-4 py-2 tabular-nums">{customer.phone ?? ""}</td>
                  <td className="px-4 py-2 tabular-nums">{customer.bin ?? ""}</td>
                  <td className="px-4 py-2 text-slate-600">
                    {[customer.withholdsVat && "VDS", customer.withholdsIncomeTax && "AIT"].filter(Boolean).join(", ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
