import type { Metadata } from "next";
import { AdminDelete } from "@/components/admin-controls";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { fromPaisa, toPaisa } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { formatDate, fromDbDate } from "@/lib/dates";
import { toBusinessDate } from "@/lib/fiscal-year";
import { formatTaka } from "@/lib/money";
import { getCustomer } from "@/modules/parties/customers";
import { customerBalances, openInvoices } from "@/modules/sales/receivables";
import { CustomerActiveToggle, CustomerForm } from "../customer-form";
import { ApplyAdvanceForm } from "./apply-advance-form";
import { RefundForm } from "./refund-form";

export const metadata: Metadata = { title: "Customer" };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { id } = await params;
  const customer = await getCustomer(prisma, DEFAULT_COMPANY_ID, id);
  if (!customer) notFound();
  const canEdit = can(user.roles, "documents.draft");
  const canPost = can(user.roles, "documents.post");
  const [balances, open, moneyAccounts] = await Promise.all([
    customerBalances(prisma, DEFAULT_COMPANY_ID, customer.id),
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
              className="rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700"
            >
              New invoice
            </Link>
          )}
          {canPost && (
            <Link
              href={`/receipts/new?customer=${customer.id}`}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Record receipt
            </Link>
          )}
          <Link href={`/customers/${customer.id}/statement`} className="text-sm text-slate-600 underline">
            Statement
          </Link>
          {canEdit && <CustomerActiveToggle id={customer.id} active={customer.active} />}
          {user.roles.includes("ADMIN") && <AdminDelete kind="customer" id={customer.id} name={customer.name} />}
        </div>
      </header>

      <section aria-label="Balances" className="grid gap-4 sm:grid-cols-3">
        {[
          { label: "Owed now", value: balances.receivable, note: "Posted invoices less receipts" },
          { label: "Retention held", value: balances.retention, note: "Due after the defect liability period" },
          { label: "Advances and credits", value: balances.advances, note: "Paid ahead, or credited after payment" },
        ].map((card) => (
          <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-sm text-slate-600">{card.label}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">{formatTaka(card.value)}</p>
            <p className="text-xs text-slate-500">{card.note}</p>
          </div>
        ))}
      </section>

      {open.length > 0 && (
        <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <h2 className="border-b border-slate-200 px-4 py-2 text-sm font-semibold">Open invoices</h2>
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-xs">
              <tr>
                <th className="px-4 py-2">Invoice</th>
                <th className="px-4 py-2">Date</th>
                <th className="px-4 py-2">Due</th>
                <th className="px-4 py-2 text-right">Billed</th>
                <th className="px-4 py-2 text-right">Open</th>
                <th className="px-4 py-2 text-right">Retention to collect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {open.map((invoice) => (
                <tr key={invoice.id}>
                  <td className="px-4 py-2 font-medium">
                    <Link href={`/invoices/${invoice.id}`} className="text-brand-700 hover:underline">
                      {invoice.number}
                    </Link>
                  </td>
                  <td className="px-4 py-2 tabular-nums">{formatDate(fromDbDate(invoice.date))}</td>
                  <td className="px-4 py-2 tabular-nums">{invoice.dueDate ? formatDate(fromDbDate(invoice.dueDate)) : ""}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatTaka(invoice.receivable)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatTaka(invoice.outstanding)}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-slate-600">
                    {Number(invoice.retentionOpen) > 0 ? formatTaka(invoice.retentionOpen) : ""}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {canPost && Number(balances.advances) > 0 && open.some((invoice) => Number(invoice.outstanding) > 0) && (
        <ApplyAdvanceForm
          customerId={customer.id}
          today={toBusinessDate()}
          invoices={open
            .filter((invoice) => Number(invoice.outstanding) > 0)
            .map((invoice) => ({ id: invoice.id, number: invoice.number, outstanding: invoice.outstanding }))}
        />
      )}

      {canEdit && Number(balances.advances) > 0 && (
        <RefundForm
          customerId={customer.id}
          available={balances.advances}
          today={toBusinessDate()}
          accounts={moneyAccounts.map((a) => ({ id: a.id, label: `${a.code} ${a.name}` }))}
        />
      )}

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
