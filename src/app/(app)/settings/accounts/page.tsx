import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { balanceLabel, buildAccountTree } from "@/lib/account-tree";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { ACCOUNT_TYPE_LABELS } from "@/lib/labels";
import { formatTaka } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { COST_HEAD_LABELS, isCostHead } from "@/lib/project-costing";
import { requireUser } from "@/lib/session";
import { trialBalance } from "@/modules/ledger/balances";
import { AccountRowActions } from "./account-row-actions";
import { AddAccountForm } from "./add-account-form";
import { CostHeadSelect } from "./cost-head-select";

export const metadata: Metadata = { title: "Chart of accounts" };

const FLAG_LABELS: [keyof FlagSet, string][] = [
  ["isCash", "Cash"],
  ["isBank", "Bank"],
  ["isMobileWallet", "Wallet"],
  ["isReceivable", "Receivable"],
  ["isPayable", "Payable"],
  ["isTax", "Tax"],
];

type FlagSet = {
  isCash: boolean;
  isBank: boolean;
  isMobileWallet: boolean;
  isReceivable: boolean;
  isPayable: boolean;
  isTax: boolean;
};

export default async function ChartOfAccountsPage() {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const isAdmin = can(user.roles, "settings.manage");

  const [accounts, tb] = await Promise.all([
    prisma.account.findMany({ where: { companyId: DEFAULT_COMPANY_ID }, orderBy: { code: "asc" } }),
    trialBalance(prisma, DEFAULT_COMPANY_ID),
  ]);
  const balances = Object.fromEntries(tb.rows.map((row) => [row.accountId, row.balance]));
  const rows = buildAccountTree(accounts, balances);
  const groups = accounts
    .filter((account) => account.isGroup && account.active)
    .map((account) => ({ id: account.id, label: `${account.code} ${account.name}` }));

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Chart of accounts</h1>
          <p className="mt-1 text-sm text-slate-600">
            Groups organise the accounts; postings go to the accounts under them. Balances include every
            posted voucher.
          </p>
        </div>
        {isAdmin && (
          <Link
            href="/settings/opening-balances"
            className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Opening balances
          </Link>
        )}
      </header>

      {isAdmin && <AddAccountForm groups={groups} />}

      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-2">Account</th>
              <th className="px-4 py-2">Type</th>
              <th className="px-4 py-2">Kind</th>
              <th className="px-4 py-2 text-right">Balance</th>
              {isAdmin && (
                <th className="px-4 py-2 text-right">
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => (
              <tr key={row.id} className={row.active ? "" : "text-slate-400"}>
                <td className="px-4 py-2" style={{ paddingLeft: `${1 + row.depth * 1.5}rem` }}>
                  <span className="tabular-nums text-slate-500">{row.code}</span>{" "}
                  <span className={row.isGroup ? "font-semibold" : ""}>{row.name}</span>
                  {!row.active && <span className="ml-2 text-xs">(inactive)</span>}
                </td>
                <td className="px-4 py-2 text-slate-600">{ACCOUNT_TYPE_LABELS[row.type]}</td>
                <td className="px-4 py-2 text-slate-600">
                  {row.isGroup
                    ? "Group"
                    : FLAG_LABELS.filter(([flag]) => row[flag])
                        .map(([, label]) => label)
                        .join(", ")}
                  {!row.isGroup && row.type === "EXPENSE" &&
                    (isAdmin ? (
                      <CostHeadSelect id={row.id} value={row.costHead} />
                    ) : (
                      <span className="text-xs">
                        Budget head: {row.costHead && isCostHead(row.costHead) ? COST_HEAD_LABELS[row.costHead].split(" (")[0] : "Other"}
                      </span>
                    ))}
                </td>
                <td className={`px-4 py-2 text-right tabular-nums ${row.isGroup ? "font-semibold" : ""}`}>
                  {balanceLabel(row.balance)}
                </td>
                {isAdmin && (
                  <td className="px-4 py-2 text-right">
                    <AccountRowActions id={row.id} name={row.name} active={row.active} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-slate-200 bg-slate-50 text-sm">
            <tr>
              <td className="px-4 py-2 font-medium" colSpan={3}>
                Total posted debit / credit
              </td>
              <td className="px-4 py-2 text-right tabular-nums">
                {formatTaka(tb.totalDebit)} / {formatTaka(tb.totalCredit)}
              </td>
              {isAdmin && <td />}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
