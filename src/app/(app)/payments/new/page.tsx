import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { formatTaka } from "@/lib/money";
import { requirePermission } from "@/lib/session";
import { SYSTEM_ACCOUNT_CODES } from "@/modules/ledger/system-accounts";
import { openBills, supplierBalances } from "@/modules/purchases/payables";
import { supplierWithholdingRates } from "@/modules/purchases/payments";
import { PaymentForm } from "../payment-form";

export const metadata: Metadata = { title: "Pay a supplier" };

export default async function NewPaymentPage({ searchParams }: { searchParams: Promise<{ supplier?: string }> }) {
  await requirePermission("documents.draft");
  const { supplier: supplierId } = await searchParams;
  const suppliers = await prisma.party.findMany({
    where: { companyId: DEFAULT_COMPANY_ID, isSupplier: true },
    orderBy: [{ active: "desc" }, { name: "asc" }],
    select: { id: true, name: true, currency: true, isForeign: true, vdsRateCode: true, tdsRateCode: true },
  });
  const supplier = suppliers.find((s) => s.id === supplierId);

  return (
    <div className="space-y-6">
      <header>
        <Link href="/payments" className="text-sm text-slate-600 underline">
          ← Payments
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">Pay a supplier</h1>
        <p className="mt-1 text-sm text-slate-600">
          Settle one or more bills, withholding VAT and income tax where the supplier&apos;s category needs it, or pay an advance.
        </p>
      </header>

      <form className="flex max-w-xl flex-wrap items-end gap-3" method="get">
        <label className="flex-1 text-sm font-medium text-slate-700">
          Supplier
          <select name="supplier" defaultValue={supplier?.id ?? ""} required className="mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm">
            <option value="" disabled>
              Choose a supplier
            </option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.isForeign ? `${s.name} (${s.currency})` : s.name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm">
          {supplier ? "Change" : "Continue"}
        </button>
      </form>

      {supplier && <SupplierPayment supplier={supplier} />}
    </div>
  );
}

async function SupplierPayment({
  supplier,
}: {
  supplier: { id: string; name: string; currency: string; isForeign: boolean; vdsRateCode: string | null; tdsRateCode: string | null };
}) {
  const today = toBusinessDate();
  const [bills, balances, rates, accounts] = await Promise.all([
    openBills(prisma, DEFAULT_COMPANY_ID, supplier.id),
    supplierBalances(prisma, DEFAULT_COMPANY_ID, supplier.id),
    supplierWithholdingRates(prisma, DEFAULT_COMPANY_ID, supplier, today),
    prisma.account.findMany({
      where: {
        companyId: DEFAULT_COMPANY_ID,
        isGroup: false,
        active: true,
        OR: [
          { isBank: true },
          { isCash: true },
          { isMobileWallet: true },
          { code: { in: [SYSTEM_ACCOUNT_CODES.supplierAdvances, SYSTEM_ACCOUNT_CODES.lcMargin] } },
        ],
      },
      orderBy: [{ isBank: "desc" }, { code: "asc" }],
      select: { id: true, code: true, name: true, isBank: true, isCash: true, isMobileWallet: true },
    }),
  ]);
  const money = accounts.filter((a) => a.isBank || a.isCash || a.isMobileWallet);
  const advanceAccounts = accounts.filter((a) => !(a.isBank || a.isCash || a.isMobileWallet));

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        We owe {supplier.name} {formatTaka(balances.payable)}.
        {Number(balances.advances) > 0 && ` Advances paid: ${formatTaka(balances.advances)}.`}
        {Number(balances.lcMargin) > 0 && ` LC margin: ${formatTaka(balances.lcMargin)}.`}
        {!supplier.isForeign && (supplier.vdsRateCode || supplier.tdsRateCode) && !rates.vds && !rates.tds && (
          <span className="text-amber-800"> The supplier&apos;s VDS/TDS rate is not in effect today; check Settings → Tax rates.</span>
        )}
      </p>
      <PaymentForm
        key={supplier.id}
        supplierId={supplier.id}
        currency={supplier.currency}
        rates={rates}
        today={today}
        paidFromAccounts={money.map((a) => ({ id: a.id, label: `${a.code} ${a.name}` }))}
        advanceAccounts={advanceAccounts.map((a) => ({ id: a.id, label: `${a.code} ${a.name}` }))}
        bills={bills.map((bill) => ({
          id: bill.id,
          number: bill.number,
          supplierInvoiceNo: bill.supplierInvoiceNo ?? "",
          date: formatDate(fromDbDate(bill.date)),
          dueDate: bill.dueDate ? formatDate(fromDbDate(bill.dueDate)) : "",
          fxRate: bill.fxRate,
          bdtLeft: bill.bdtLeft,
          foreignLeft: bill.foreignLeft,
        }))}
      />
    </div>
  );
}
