import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { canDecideClaim } from "@/lib/claim-approval";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { formatTaka } from "@/lib/money";
import { canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { listAttachments } from "@/modules/expenses/attachments";
import { canSeeClaim, getClaim } from "@/modules/expenses/claims";
import { ClaimStatus, claimStatusLabel } from "../claim-status";
import { DecideClaimForm } from "./decide-form";
import { AdminPurge } from "@/components/admin-controls";

export const metadata: Metadata = { title: "Expense claim" };

const when = (date: Date) => date.toLocaleString("en-GB", { timeZone: "Asia/Dhaka", dateStyle: "medium", timeStyle: "short" });

export default async function ClaimPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ submitted?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const claim = await getClaim(prisma, DEFAULT_COMPANY_ID, id);
  if (!claim) notFound();
  if (!canSeeClaim(claim, user)) redirect("/?denied=1");
  const { submitted } = await searchParams;
  const files = await listAttachments(prisma, DEFAULT_COMPANY_ID, "expense_claim", claim.id);
  const decision = canDecideClaim(claim.state, user);
  const needsManager = claim.state.projectManagerId !== null && claim.state.projectManagerId !== claim.submittedById;

  const rows: [string, React.ReactNode][] = [
    ["Amount", <span key="a" className="font-semibold tabular-nums">{formatTaka(claim.amount.toString())}</span>],
    ["Date", formatDate(fromDbDate(claim.date))],
    ["Kind of expense", `${claim.expenseAccount.name} (${claim.expenseAccount.code})`],
    ["Project", claim.project ? `${claim.project.code} · ${claim.project.name}` : "Office / no project"],
    [
      "Paid by",
      claim.paidFromAccount
        ? `The company, from ${claim.paidFromAccount.code} ${claim.paidFromAccount.name}`
        : `${claim.employee?.name ?? "Employee"} (settled against their advance)`,
    ],
    ["Submitted by", `${claim.submittedBy.name}, ${when(claim.createdAt)}`],
  ];
  if (claim.managerApprovedBy && claim.managerApprovedAt) {
    rows.push(["Project manager", `Approved by ${claim.managerApprovedBy.name}, ${when(claim.managerApprovedAt)}`]);
  }
  if (claim.approvedBy && claim.approvedAt) {
    rows.push(["Accounts", `Approved by ${claim.approvedBy.name}, ${when(claim.approvedAt)}`]);
  }
  if (claim.rejectionReason) rows.push(["Rejected because", claim.rejectionReason]);

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <header>
        <Link href="/expenses" className="text-sm text-slate-600 underline">
          ← Expenses
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold">{claim.description}</h1>
          <ClaimStatus status={claim.status} label={claimStatusLabel(claim.status, claim.managerApprovedById !== null, needsManager)} />
        </div>
      </header>
      {submitted && <p className="rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800">Submitted. You will see it here as it is approved.</p>}

      <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
        {rows.map(([term, value]) => (
          <div key={term} className="grid gap-1 px-4 py-2.5 sm:grid-cols-3">
            <dt className="text-slate-500">{term}</dt>
            <dd className="sm:col-span-2">{value}</dd>
          </div>
        ))}
        {claim.voucher && (
          <div className="grid gap-1 px-4 py-2.5 sm:grid-cols-3">
            <dt className="text-slate-500">Posted as</dt>
            <dd className="sm:col-span-2">
              {canViewVouchers(user.roles) ? (
                <Link href={`/vouchers/${claim.voucher.id}`} className="underline">
                  {claim.voucher.number}
                </Link>
              ) : (
                claim.voucher.number
              )}
            </dd>
          </div>
        )}
      </dl>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-slate-700">Receipt</h2>
        {files.length === 0 ? (
          <p className="text-sm text-slate-500">No receipt attached.</p>
        ) : (
          files.map((file) =>
            file.mimeType.startsWith("image/") && !file.mimeType.includes("hei") ? (
              <a key={file.id} href={`/attachments/${file.id}`} target="_blank" rel="noreferrer" className="block">
                {/* eslint-disable-next-line @next/next/no-img-element -- served from our own authorised route */}
                <img src={`/attachments/${file.id}`} alt={`Receipt: ${file.fileName}`} className="max-h-96 rounded-md border border-slate-200" />
              </a>
            ) : (
              <a key={file.id} href={`/attachments/${file.id}`} target="_blank" rel="noreferrer" className="text-sm underline">
                {file.fileName}
              </a>
            ),
          )
        )}
      </section>

      {decision.allowed && (
        <DecideClaimForm
          id={claim.id}
          step={decision.step}
          posts={decision.posts}
          amount={formatTaka(claim.amount.toString())}
        />
      )}
      {user.roles.includes("ADMIN") && <AdminPurge kind="expense_claim" id={claim.id} label={`the expense "${claim.description}"`} />}
    </div>
  );
}
