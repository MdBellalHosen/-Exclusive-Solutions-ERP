import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { listSuppliers } from "@/modules/parties/suppliers";

export const metadata: Metadata = { title: "Suppliers" };

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { q } = await searchParams;
  const suppliers = await listSuppliers(prisma, DEFAULT_COMPANY_ID, { search: q });

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Suppliers</h1>
          <p className="mt-1 text-sm text-slate-600">
            Panel, inverter and battery makers abroad, and local suppliers, contractors and C&amp;F agents.
          </p>
        </div>
        {can(user.roles, "documents.draft") && (
          <Link href="/suppliers/new" className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">
            New supplier
          </Link>
        )}
      </header>

      <form className="flex max-w-md gap-2" role="search">
        <input
          name="q"
          defaultValue={q}
          placeholder="Search by name, code or phone"
          aria-label="Search suppliers"
          className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
        />
        <button type="submit" className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm">
          Search
        </button>
      </form>

      {suppliers.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-600">
          {q ? "No suppliers match that search." : "No suppliers yet."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2">Name</th>
                <th className="px-4 py-2">Where</th>
                <th className="px-4 py-2">BIN</th>
                <th className="px-4 py-2">VDS</th>
                <th className="px-4 py-2">TDS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {suppliers.map((supplier) => (
                <tr key={supplier.id} className={supplier.active ? "hover:bg-slate-50" : "text-slate-400"}>
                  <td className="px-4 py-2 font-medium">
                    <Link href={`/suppliers/${supplier.id}`} className="text-brand-700 hover:underline">
                      {supplier.name}
                    </Link>
                    {supplier.code && <span className="ml-2 text-xs text-slate-500">{supplier.code}</span>}
                    {!supplier.active && <span className="ml-2 text-xs">(inactive)</span>}
                  </td>
                  <td className="px-4 py-2">{supplier.isForeign ? `Foreign · ${supplier.currency}` : "Local"}</td>
                  <td className="px-4 py-2 tabular-nums">{supplier.bin ?? ""}</td>
                  <td className="px-4 py-2">{supplier.vdsRateCode ?? ""}</td>
                  <td className="px-4 py-2">{supplier.tdsRateCode ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
