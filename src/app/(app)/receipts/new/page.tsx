import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { requirePermission } from "@/lib/session";
import { openInvoices } from "@/modules/sales/receivables";
import { ReceiptForm } from "../receipt-form";

export const metadata: Metadata = { title: "Record receipt" };

export default async function NewReceiptPage({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  await requirePermission("documents.post");
  const { customer: customerId } = await searchParams;

  const customers = await prisma.party.findMany({
    where: { companyId: DEFAULT_COMPANY_ID, isCustomer: true },
    orderBy: [{ active: "desc" }, { name: "asc" }],
    select: { id: true, name: true, withholdsVat: true, withholdsIncomeTax: true },
  });
  const customer = customers.find((c) => c.id === customerId);

  return (
    <div className="space-y-6">
      <header>
        <Link href="/receipts" className="text-sm text-slate-600 underline">
          ← Receipts
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">Record a customer receipt</h1>
        <p className="mt-1 text-sm text-slate-600">
          Money from a customer, settling one or more invoices. Anything extra is kept as an advance.
        </p>
      </header>

      <form className="flex max-w-xl flex-wrap items-end gap-3" method="get">
        <label className="flex-1 text-sm font-medium text-slate-700">
          Customer
          <select
            name="customer"
            defaultValue={customer?.id ?? ""}
            required
            className="mt-1 block w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
          >
            <option value="" disabled>
              Choose a customer
            </option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm">
          {customer ? "Change" : "Continue"}
        </button>
      </form>

      {customer && <CustomerReceipt customer={customer} />}
    </div>
  );
}

async function CustomerReceipt({
  customer,
}: {
  customer: { id: string; name: string; withholdsVat: boolean; withholdsIncomeTax: boolean };
}) {
  const [invoices, depositAccounts] = await Promise.all([
    openInvoices(prisma, DEFAULT_COMPANY_ID, customer.id),
    prisma.account.findMany({
      where: {
        companyId: DEFAULT_COMPANY_ID,
        isGroup: false,
        active: true,
        OR: [{ isBank: true }, { isCash: true }, { isMobileWallet: true }],
      },
      orderBy: [{ isBank: "desc" }, { code: "asc" }],
      select: { id: true, code: true, name: true },
    }),
  ]);

  return (
    <ReceiptForm
      key={customer.id}
      customerId={customer.id}
      withholds={{ vat: customer.withholdsVat, incomeTax: customer.withholdsIncomeTax }}
      today={toBusinessDate()}
      depositAccounts={depositAccounts.map((a) => ({ id: a.id, label: `${a.code} ${a.name}` }))}
      invoices={invoices.map((invoice) => ({
        id: invoice.id,
        number: invoice.number,
        date: formatDate(fromDbDate(invoice.date)),
        dueDate: invoice.dueDate ? formatDate(fromDbDate(invoice.dueDate)) : "",
        outstanding: invoice.outstanding,
        retentionOpen: invoice.retentionOpen,
      }))}
    />
  );
}
