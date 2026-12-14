import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { listTaxRates } from "@/modules/setup/tax-rates";
import { AddTaxRateForm, EndTaxRateForm } from "./tax-rate-forms";

export const metadata: Metadata = { title: "Tax rates" };

const KIND_LABELS: Record<string, string> = {
  VAT: "VAT on sales and purchases",
  VDS: "VAT deducted at source from suppliers",
  TDS: "Income tax deducted at source from suppliers",
  AIT: "Advance income tax",
};

export default async function TaxRatesPage() {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const isAdmin = can(user.roles, "settings.manage");
  const today = toBusinessDate();
  const rates = await listTaxRates(prisma, DEFAULT_COMPANY_ID);
  const kinds = ["VAT", "VDS", "TDS", "AIT"].filter((kind) => rates.some((rate) => rate.kind === kind));

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Tax rates</h1>
        <p className="mt-1 text-sm text-slate-600">
          Every VAT, VDS and TDS rate the ERP uses, with the dates it applies. Rates change by NBR notification: add the
          new rate from its start date instead of editing the old one. Confirm each rate with the VAT and tax consultant.
        </p>
      </header>

      {isAdmin && <AddTaxRateForm today={today} />}

      {kinds.map((kind) => (
        <section key={kind} className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <h2 className="border-b border-slate-200 px-4 py-2 text-sm font-semibold">{KIND_LABELS[kind]}</h2>
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2">Code</th>
                <th className="px-4 py-2">Name</th>
                <th className="px-4 py-2 text-right">Rate</th>
                <th className="px-4 py-2">From</th>
                <th className="px-4 py-2">To</th>
                {isAdmin && <th className="px-4 py-2" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rates
                .filter((rate) => rate.kind === kind)
                .map((rate) => {
                  const ended = rate.effectiveTo !== null && fromDbDate(rate.effectiveTo) < today;
                  return (
                    <tr key={rate.id} className={ended || !rate.active ? "text-slate-400" : ""}>
                      <td className="px-4 py-2 font-medium">{rate.code}</td>
                      <td className="px-4 py-2">
                        {rate.name}
                        {rate.description && <span className="block text-xs text-slate-500">{rate.description}</span>}
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums">{Number(rate.rate.toString())}%</td>
                      <td className="px-4 py-2 tabular-nums">{formatDate(fromDbDate(rate.effectiveFrom))}</td>
                      <td className="px-4 py-2 tabular-nums">{rate.effectiveTo ? formatDate(fromDbDate(rate.effectiveTo)) : "Open"}</td>
                      {isAdmin && <td className="px-4 py-2">{!rate.effectiveTo && <EndTaxRateForm id={rate.id} today={today} />}</td>}
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
