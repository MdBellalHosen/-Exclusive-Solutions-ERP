import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/session";
import { CustomerForm } from "../customer-form";

export const metadata: Metadata = { title: "New customer" };

export default async function NewCustomerPage() {
  await requirePermission("documents.draft");
  return (
    <div className="space-y-6">
      <header>
        <Link href="/customers" className="text-sm text-slate-600 underline">
          ← Customers
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">New customer</h1>
      </header>
      <CustomerForm canEdit />
    </div>
  );
}
