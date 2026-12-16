import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { getBooksCheck } from "@/modules/setup/go-live";
import { ComparisonTable } from "../../comparison-table";
import { KIND_LABELS } from "../../labels";

export const metadata: Metadata = { title: "Comparison with the old books" };

export default async function CheckPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { id } = await params;
  const check = await getBooksCheck(prisma, DEFAULT_COMPANY_ID, id);
  if (!check) notFound();
  return (
    <div className="space-y-5">
      <header>
        <Link href="/go-live" className="text-sm text-slate-600 underline">
          ← Go-live
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">{KIND_LABELS[check.kind]}</h1>
        <p className="mt-1 text-sm text-slate-600">
          As on {formatDate(fromDbDate(check.asOf))}
          {check.openingOnly ? ", against the opening balances" : ""} · {check.fileName} · compared by {check.createdBy.name} on{" "}
          {check.createdAt.toLocaleString("en-GB", { timeZone: "Asia/Dhaka", dateStyle: "medium", timeStyle: "short" })}
        </p>
        <p className={`mt-2 text-sm ${check.differences === 0 ? "text-green-700" : "font-medium text-red-700"}`}>
          {check.differences === 0 ? `Everything agrees: ${check.matched} rows.` : `${check.differences} differences, ${check.matched} rows agree.`}
        </p>
      </header>
      <ComparisonTable result={check.result} kind={check.kind} />
    </div>
  );
}
