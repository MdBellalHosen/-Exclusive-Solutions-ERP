import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { ClearForm } from "./clear-form";

export const metadata: Metadata = { title: "Clear all entries" };
export const dynamic = "force-dynamic";

export default async function ClearDataPage() {
  const user = await requireUser();
  if (!user.roles.includes("ADMIN")) redirect("/?denied=1");
  const where = { companyId: DEFAULT_COMPANY_ID };
  const [vouchers, invoices, bills, expenses, parties, projects, stockMovements] = await Promise.all([
    prisma.voucher.count({ where }),
    prisma.invoice.count({ where }),
    prisma.bill.count({ where }),
    prisma.expenseClaim.count({ where }),
    prisma.party.count({ where }),
    prisma.project.count({ where }),
    prisma.stockMovement.count({ where }),
  ]);
  return (
    <div className="max-w-3xl space-y-5">
      <header>
        <h1 className="text-2xl font-semibold">Clear all entries</h1>
        <p className="mt-1 text-sm text-slate-600">
          A fresh start, for removing test entries before the company starts keeping its real books here. Only Admins see this page.
        </p>
      </header>
      <section className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-red-200 bg-red-50/60 p-4 text-sm">
          <h2 className="font-semibold text-red-800">Removed</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">
            <li>{vouchers} vouchers, with receipts, payments and opening balances</li>
            <li>{invoices} invoices and {bills} bills, with their credit and debit notes</li>
            <li>{expenses} expenses, cheques, bank statements and reconciliations</li>
            <li>{stockMovements} stock movements, so every item goes back to zero</li>
            <li>Recurring templates, books checks and go-live sign-offs</li>
          </ul>
          <p className="mt-2 text-slate-600">Numbering starts again from 1.</p>
        </div>
        <div className="rounded-xl border border-green-200 bg-green-50/60 p-4 text-sm">
          <h2 className="font-semibold text-green-800">Kept</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-700">
            <li>Company details, chart of accounts and bank accounts</li>
            <li>Tax rates, fiscal years and periods</li>
            <li>Inventory items, with their prices</li>
            <li>Users, roles and 2FA</li>
            <li>The audit trail, which records this clear</li>
          </ul>
        </div>
      </section>
      <ClearForm parties={parties} projects={projects} />
    </div>
  );
}
