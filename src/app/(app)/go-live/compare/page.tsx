import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { goLiveDate } from "@/modules/setup/go-live";
import { CompareForm } from "./compare-form";

export const metadata: Metadata = { title: "Compare with the old books" };

export default async function ComparePage({ searchParams }: { searchParams: Promise<{ kind?: string }> }) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { kind } = await searchParams;
  const date = await goLiveDate(prisma, DEFAULT_COMPANY_ID);
  return (
    <div className="space-y-5">
      <header>
        <Link href="/go-live" className="text-sm text-slate-600 underline">
          ← Go-live
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">Compare with the old books</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          Export the figures from the old system (Tally, Excel or other) as CSV and compare them here. At go-live, compare against the
          opening balances. During the parallel run, compare each month end: the trial balance, bank balances and receivables must
          agree before the old books are switched off.
        </p>
      </header>
      <CompareForm
        defaultKind={kind === "CUSTOMERS" || kind === "SUPPLIERS" ? kind : "TRIAL_BALANCE"}
        goLiveDate={date}
        today={toBusinessDate()}
      />
    </div>
  );
}
