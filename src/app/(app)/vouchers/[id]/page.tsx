import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CompanyLogo } from "@/components/company-logo";
import { StatusBadge } from "@/components/ui/status-badge";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { firstOnOrAfter } from "@/lib/recurring";
import { VOUCHER_TYPE_LABELS } from "@/lib/labels";
import { amountInWords, formatTaka } from "@/lib/money";
import { can, canPostVoucher, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { cashWarnings } from "@/modules/banking/books";
import { listAttachments } from "@/modules/expenses/attachments";
import { getVoucher } from "@/modules/ledger/queries";
import { AdminPurge, AdminReopen } from "@/components/admin-controls";
import { VoucherActions } from "./voucher-actions";
import { AttachForm, RepeatForm } from "./voucher-extras";

export const metadata: Metadata = { title: "Voucher" };

function amountCell(value: { toString(): string }): string {
  const text = value.toString();
  return Number(text) === 0 ? "" : formatTaka(text, { symbol: false });
}

export default async function VoucherPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");

  const { id } = await params;
  const voucher = await getVoucher(prisma, DEFAULT_COMPANY_ID, id);
  if (!voucher) notFound();

  const total = voucher.totalAmount.toString();
  const typeLabel = VOUCHER_TYPE_LABELS[voucher.type] ?? voucher.type;
  const isOpen = voucher.status === "DRAFT" || voucher.status === "SUBMITTED";
  const postCheck = isOpen
    ? canPostVoucher({
        actorId: user.id,
        actorRoles: user.roles,
        createdById: voucher.createdById,
        voucherType: voucher.type,
        amount: total,
      })
    : null;
  const negativeCash = await cashWarnings(prisma, voucher.id);
  const files = await listAttachments(prisma, DEFAULT_COMPANY_ID, "voucher", voucher.id);
  const manual = ["PAYMENT", "RECEIPT", "JOURNAL", "CONTRA"].includes(voucher.type);
  const voucherDay = Number(fromDbDate(voucher.date).slice(8, 10));

  return (
    <div className="space-y-6">
      {negativeCash.map((warning) => (
        <p key={warning.accountId} role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 print:hidden">
          {isOpen ? "Posting this voucher takes" : "This voucher took"} {warning.account} to {formatTaka(warning.balance)} at the end of
          the day. Cash cannot be negative: check that the money came from this account, or enter the missing receipt first.
        </p>
      ))}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/vouchers" className="text-sm text-slate-600 underline print:hidden">
            ← Vouchers
          </Link>
          <p className="mt-2 flex items-center gap-2 text-sm font-medium text-slate-500 print:mt-0">
            <CompanyLogo size={40} />
            Exclusive Solutions Ltd.
          </p>
          <h1 className="text-2xl font-semibold">
            {typeLabel} voucher {voucher.number ?? <span className="text-slate-400">(not numbered yet)</span>}
          </h1>
        </div>
        <StatusBadge status={voucher.status} />
      </header>

      <dl className="grid gap-4 rounded-xl border border-slate-200 bg-white p-5 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="text-slate-500">Date</dt>
          <dd className="font-medium tabular-nums">{formatDate(fromDbDate(voucher.date))}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Reference</dt>
          <dd className="font-medium">{voucher.reference ?? "None"}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Entered by</dt>
          <dd className="font-medium">{voucher.createdBy.name}</dd>
        </div>
        <div>
          <dt className="text-slate-500">{voucher.approvedBy ? "Approved by" : "Submitted by"}</dt>
          <dd className="font-medium">{voucher.approvedBy?.name ?? voucher.submittedBy?.name ?? "None"}</dd>
        </div>
        {voucher.narration && (
          <div className="sm:col-span-2 lg:col-span-4">
            <dt className="text-slate-500">Narration</dt>
            <dd className="font-medium">{voucher.narration}</dd>
          </div>
        )}
        {voucher.reversalOf && (
          <div className="sm:col-span-2 lg:col-span-4">
            <dt className="text-slate-500">Reverses</dt>
            <dd>
              <Link href={`/vouchers/${voucher.reversalOf.id}`} className="font-medium text-brand-700 underline">
                {voucher.reversalOf.number}
              </Link>
            </dd>
          </div>
        )}
        {voucher.reversedBy && (
          <div className="sm:col-span-2 lg:col-span-4">
            <dt className="text-slate-500">Reversed by</dt>
            <dd>
              <Link href={`/vouchers/${voucher.reversedBy.id}`} className="font-medium text-brand-700 underline">
                {voucher.reversedBy.number}
              </Link>
            </dd>
          </div>
        )}
      </dl>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[700px] text-sm">
          <thead className="text-left text-xs">
            <tr>
              <th className="px-4 py-2">Account</th>
              <th className="px-4 py-2">Party / project</th>
              <th className="px-4 py-2">Note</th>
              <th className="px-4 py-2 text-right">Debit (৳)</th>
              <th className="px-4 py-2 text-right">Credit (৳)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {voucher.lines.map((line) => (
              <tr key={line.id}>
                <td className="px-4 py-2">
                  <span className="tabular-nums text-slate-500">{line.account.code}</span> {line.account.name}
                </td>
                <td className="px-4 py-2 text-slate-600">
                  {[line.party?.name, line.project && `${line.project.code} ${line.project.name}`]
                    .filter(Boolean)
                    .join(" · ")}
                </td>
                <td className="px-4 py-2 text-slate-600">{line.narration ?? ""}</td>
                <td className="px-4 py-2 text-right tabular-nums">{amountCell(line.debit)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{amountCell(line.credit)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-slate-200 bg-slate-50 font-semibold">
            <tr>
              <td className="px-4 py-2" colSpan={3}>
                Total
              </td>
              <td className="px-4 py-2 text-right tabular-nums">{formatTaka(total, { symbol: false })}</td>
              <td className="px-4 py-2 text-right tabular-nums">{formatTaka(total, { symbol: false })}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {voucher.allocations.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
          <h2 className="mb-2 font-semibold">{voucher.allocations.some((a) => a.bill) ? "Bills settled" : "Invoices settled"}</h2>
          <ul className="space-y-1">
            {voucher.allocations.map((a) => (
              <li key={a.id} className="tabular-nums">
                {a.invoice ? (
                  <Link href={`/invoices/${a.invoice.id}`} className="font-medium text-brand-700 underline">
                    {a.invoice.number}
                  </Link>
                ) : a.bill ? (
                  <Link href={`/bills/${a.bill.id}`} className="font-medium text-brand-700 underline">
                    {a.bill.number}
                  </Link>
                ) : (
                  "Document"
                )}
                {a.bill && a.foreignAmount !== null && ` · ${a.bill.currency} ${formatTaka(a.foreignAmount.toString(), { symbol: false })} ·`}
                : {formatTaka(a.amount.toString())}
                {Number(a.retentionAmount) !== 0 && ` · retention ${formatTaka(a.retentionAmount.toString())}`}
                {Number(a.vdsAmount) !== 0 && ` · VDS ${formatTaka(a.vdsAmount.toString())}`}
                {Number(a.incomeTaxAmount) !== 0 && ` · ${a.bill ? "TDS" : "AIT"} ${formatTaka(a.incomeTaxAmount.toString())}`}
                {a.certificateNo && ` · certificate ${a.certificateNo}`}
              </li>
            ))}
          </ul>
          {voucher.vdsCertificate && (
            <p className="mt-2">
              Mushak 6.6 VDS certificate:{" "}
              <Link href={`/payments/vds/${voucher.vdsCertificate.id}`} className="font-medium text-brand-700 underline">
                {voucher.vdsCertificate.number}
              </Link>
            </p>
          )}
        </section>
      )}

      <p className="text-sm">
        <span className="text-slate-500">In words: </span>
        <span className="font-medium">{amountInWords(total)}</span>
      </p>

      {/* Signature lines for the printed voucher (PRD VCH-7). */}
      <div className="hidden grid-cols-3 gap-8 pt-16 text-center text-sm print:grid">
        <p className="border-t border-slate-400 pt-2">Prepared by</p>
        <p className="border-t border-slate-400 pt-2">Checked by</p>
        <p className="border-t border-slate-400 pt-2">Approved by</p>
      </div>

      <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-sm print:hidden">
        <h2 className="font-semibold">Attachments</h2>
        {files.length === 0 ? (
          <p className="text-slate-500">None yet.</p>
        ) : (
          <ul className="space-y-1">
            {files.map((f) => (
              <li key={f.id}>
                <a href={`/attachments/${f.id}`} target="_blank" rel="noreferrer" className="text-brand-700 underline">
                  {f.fileName}
                </a>{" "}
                <span className="text-xs text-slate-500">{Math.ceil(f.sizeBytes / 1024)} KB</span>
              </li>
            ))}
          </ul>
        )}
        {can(user.roles, "attachments.upload") && <AttachForm voucherId={voucher.id} />}
      </section>

      {manual && voucher.status !== "CANCELLED" && can(user.roles, "documents.draft") && (
        <details className="rounded-xl border border-slate-200 bg-white p-4 text-sm print:hidden">
          <summary className="cursor-pointer font-semibold">Repeat this voucher every month</summary>
          <p className="mt-2 text-slate-600">
            For rent, salaries, depreciation and the like. Each month a draft copy is made on the chosen day, to check and post as usual.{" "}
            <Link href="/vouchers/recurring" className="underline">
              See all recurring vouchers
            </Link>
          </p>
          <div className="mt-3">
            <RepeatForm
              voucherId={voucher.id}
              name={(voucher.narration ?? "").slice(0, 80)}
              day={voucherDay}
              start={firstOnOrAfter(toBusinessDate(), voucherDay)}
            />
          </div>
        </details>
      )}

      <VoucherActions
        id={voucher.id}
        status={voucher.status}
        canEdit={voucher.status === "DRAFT" && can(user.roles, "documents.draft")}
        canSubmit={voucher.status === "DRAFT" && can(user.roles, "documents.draft")}
        canCancel={isOpen && can(user.roles, "documents.draft")}
        post={
          postCheck
            ? postCheck.allowed
              ? { allowed: true, label: postCheck.needsApproval ? "Approve and post" : "Post to ledger" }
              : { allowed: false, reason: postCheck.reason }
            : null
        }
        canReverse={
          voucher.status === "POSTED" &&
          !voucher.reversedBy &&
          voucher.type !== "SALES" &&
          voucher.type !== "PURCHASE" &&
          voucher.type !== "CREDIT_NOTE" &&
          voucher.type !== "DEBIT_NOTE" &&
          can(user.roles, "documents.post")
        }
        today={toBusinessDate()}
      />
      {user.roles.includes("ADMIN") && voucher.status === "POSTED" && !voucher.reversedBy && manual && !voucher.reversalOfId && (
        <AdminReopen kind="voucher" id={voucher.id} today={toBusinessDate()} />
      )}
      {user.roles.includes("ADMIN") && <AdminPurge kind="voucher" id={voucher.id} label={`voucher ${voucher.number ?? "(draft)"}`} />}
    </div>
  );
}
