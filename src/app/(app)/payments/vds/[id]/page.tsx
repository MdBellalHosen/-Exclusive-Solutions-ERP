import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CompanyLogo } from "@/components/company-logo";
import { PrintButton } from "@/components/ui/print-button";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { amountInWords, formatTaka, fromPaisa, toPaisa } from "@/lib/money";
import { canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { getVdsCertificate } from "@/modules/purchases/payments";

export const metadata: Metadata = { title: "Mushak 6.6 VDS certificate" };

const money = (value: { toString(): string }) => formatTaka(value.toString(), { symbol: false });

export default async function VdsCertificatePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { id } = await params;
  const certificate = await getVdsCertificate(prisma, DEFAULT_COMPANY_ID, id);
  if (!certificate) notFound();
  const rows = certificate.voucher.allocations.filter((a) => toPaisa(a.vdsAmount.toString()) > 0n);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 print:hidden">
        <Link href="/payments" className="text-sm text-slate-600 underline">
          ← Payments
        </Link>
        <div className="flex items-center gap-3">
          <Link href={`/vouchers/${certificate.voucherId}`} className="text-sm text-slate-600 underline">
            Payment {certificate.voucher.number}
          </Link>
          <PrintButton />
        </div>
      </div>

      {certificate.voucher.reversedBy && (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 print:hidden">
          The payment was reversed by {certificate.voucher.reversedBy.number}. Tell the supplier this certificate is withdrawn.
        </p>
      )}

      {/* Mushak 6.6 layout. Confirm the final print format with the VAT consultant. */}
      <article className="space-y-5 rounded-lg border border-slate-200 bg-white p-6 print:border-0 print:p-0">
        <header className="relative text-center">
          <CompanyLogo size={64} className="absolute left-0 top-0" />
          <p className="text-xs text-slate-500">Mushak-6.6 · মূসক-৬.৬</p>
          <h1 className="text-xl font-semibold">Certificate of VAT Deducted at Source · উৎসে কর কর্তন সনদপত্র</h1>
        </header>

        <div className="grid gap-4 text-sm sm:grid-cols-2">
          <section>
            <h2 className="text-xs font-semibold uppercase text-slate-500">Withholding entity</h2>
            <p className="font-medium">{certificate.company.name}</p>
            <p className="whitespace-pre-line text-slate-700">{certificate.company.address}</p>
            <p>BIN: {certificate.company.bin ?? <span className="font-medium text-red-700">not set</span>}</p>
          </section>
          <section>
            <h2 className="text-xs font-semibold uppercase text-slate-500">Supplier</h2>
            <p className="font-medium">{certificate.supplier.name}</p>
            <p className="whitespace-pre-line text-slate-700">{certificate.supplier.address}</p>
            <p>BIN: {certificate.supplier.bin ?? "None"}</p>
          </section>
        </div>

        <dl className="grid gap-2 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-slate-500">Certificate no.</dt>
            <dd className="font-medium">{certificate.number}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Date of deduction</dt>
            <dd className="font-medium tabular-nums">{formatDate(fromDbDate(certificate.date))}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Payment voucher</dt>
            <dd className="font-medium">{certificate.voucher.number}</dd>
          </div>
        </dl>

        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-y border-slate-300 bg-slate-50 text-left text-xs text-slate-600">
              <th className="px-2 py-2">Sl.</th>
              <th className="px-2 py-2">Supplier&apos;s tax invoice (Mushak 6.3) no.</th>
              <th className="px-2 py-2">Invoice date</th>
              <th className="px-2 py-2 text-right">Value of supply ৳</th>
              <th className="px-2 py-2 text-right">VAT on the invoice ৳</th>
              <th className="px-2 py-2 text-right">VAT deducted ৳</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row, i) => (
              <tr key={row.id}>
                <td className="px-2 py-2 tabular-nums">{i + 1}</td>
                <td className="px-2 py-2">
                  {row.bill?.supplierInvoiceNo ?? "—"} <span className="text-xs text-slate-500">({row.bill?.number})</span>
                </td>
                <td className="px-2 py-2 tabular-nums">{row.bill ? formatDate(fromDbDate(row.bill.date)) : ""}</td>
                <td className="px-2 py-2 text-right tabular-nums">{row.bill ? money(row.bill.total) : ""}</td>
                <td className="px-2 py-2 text-right tabular-nums">{row.bill ? money(row.bill.vatTotal) : ""}</td>
                <td className="px-2 py-2 text-right tabular-nums">{money(row.vdsAmount)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-slate-300 font-semibold">
            <tr>
              <td colSpan={5} className="px-2 py-2 text-right">
                Total VAT deducted
              </td>
              <td className="px-2 py-2 text-right tabular-nums">{money(certificate.amount)}</td>
            </tr>
          </tfoot>
        </table>
        <p className="text-sm">
          <span className="text-slate-500">In words: </span>
          <span className="font-medium">{amountInWords(fromPaisa(toPaisa(certificate.amount.toString())))}</span>
        </p>
        <p className="text-xs text-slate-500">
          The VAT deducted is deposited to the government treasury by the withholding entity within the time set by law.
        </p>
        <div className="grid grid-cols-2 gap-8 pt-12 text-center text-sm">
          <p className="border-t border-slate-400 pt-2">Received by (supplier)</p>
          <p className="border-t border-slate-400 pt-2">Authorised signature (withholding entity)</p>
        </div>
      </article>
    </div>
  );
}
