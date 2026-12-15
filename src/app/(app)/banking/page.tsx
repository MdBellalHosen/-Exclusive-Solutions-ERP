import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { formatTaka } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { listMoneyAccounts } from "@/modules/banking/books";
import { AddMoneyAccountForm } from "./add-account-form";

export const metadata: Metadata = { title: "Cash and bank" };

const KIND_LABELS = { CASH: "Cash", BANK: "Bank", WALLET: "Mobile wallet" } as const;

export default async function BankingPage() {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const today = toBusinessDate();
  const accounts = await listMoneyAccounts(prisma, DEFAULT_COMPANY_ID, today);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Cash and bank</h1>
        <p className="mt-1 text-sm text-slate-600">
          Every cash box, bank account and mobile wallet, with today&apos;s balance. Open one for its cash or bank book.
        </p>
      </header>

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2">Account</th>
              <th className="px-4 py-2">Kind</th>
              <th className="px-4 py-2">Last entry</th>
              <th className="px-4 py-2 text-right">Balance ৳</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {accounts.map((account) => {
              const negative = Number(account.balance) < 0;
              return (
                <tr key={account.id} className={account.active ? "hover:bg-slate-50" : "text-slate-400"}>
                  <td className="px-4 py-2 font-medium">
                    <Link href={`/banking/${account.id}`} className="text-brand-700 hover:underline">
                      {account.code} {account.name}
                    </Link>
                    {!account.active && <span className="ml-2 text-xs">(inactive)</span>}
                  </td>
                  <td className="px-4 py-2">{KIND_LABELS[account.kind]}</td>
                  <td className="px-4 py-2 tabular-nums">{account.lastEntry ? formatDate(account.lastEntry) : ""}</td>
                  <td className={`px-4 py-2 text-right tabular-nums ${negative ? "font-medium text-red-700" : ""}`}>
                    {formatTaka(account.balance, { symbol: false })}
                    {negative && account.kind === "CASH" && <span className="block text-xs">Cash cannot be below zero: check the entries</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {can(user.roles, "settings.manage") && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">Add a cash box, bank account or wallet</h2>
          <p className="text-sm text-slate-600">It gets its own ledger account under 1100 Cash and bank, and its own book.</p>
          <AddMoneyAccountForm />
        </section>
      )}
    </div>
  );
}
