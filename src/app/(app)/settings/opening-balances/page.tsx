import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { requirePermission } from "@/lib/session";
import { postingAccounts } from "@/modules/ledger/queries";
import { OPENING_BALANCES_REFERENCE } from "@/modules/ledger/vouchers";
import { OpeningBalancesForm } from "./opening-balances-form";

export const metadata: Metadata = { title: "Opening balances" };

export default async function OpeningBalancesPage() {
  await requirePermission("settings.manage");

  const existing = await prisma.voucher.findFirst({
    where: {
      companyId: DEFAULT_COMPANY_ID,
      reference: OPENING_BALANCES_REFERENCE,
      status: "POSTED",
      reversedBy: { is: null },
    },
    select: { id: true, number: true, date: true },
  });

  return (
    <div className="space-y-6">
      <header>
        <Link href="/settings/accounts" className="text-sm text-slate-600 underline">
          ← Chart of accounts
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">Opening balances</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          Enter each account&apos;s balance from the old books on the go-live day: assets and expenses usually
          as debits; liabilities, equity and income as credits. They are posted once, as one journal voucher.
        </p>
      </header>

      {existing ? (
        <p className="rounded-lg border border-slate-200 bg-white px-5 py-4 text-sm">
          Opening balances were posted on {formatDate(fromDbDate(existing.date))} as{" "}
          <Link href={`/vouchers/${existing.id}`} className="font-medium text-brand-700 underline">
            {existing.number}
          </Link>
          . To change them, reverse that voucher, then enter them again here.
        </p>
      ) : (
        <OpeningBalancesForm
          accounts={await postingAccounts(prisma, DEFAULT_COMPANY_ID)}
          defaultDate={toBusinessDate()}
        />
      )}
    </div>
  );
}
