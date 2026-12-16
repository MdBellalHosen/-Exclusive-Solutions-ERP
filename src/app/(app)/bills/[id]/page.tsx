import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { CompanyLogo } from "@/components/company-logo";
import { OpeningDocument } from "@/components/opening-document";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { formatTaka } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { getBill, inputVatClaimable, landedCostSummary } from "@/modules/purchases/bills";
import { AdminPurge, AdminReopen } from "@/components/admin-controls";
import { toBusinessDate } from "@/lib/fiscal-year";
import { BillActions } from "./bill-actions";

export const metadata: Metadata = { title: "Bill" };

const money = (value: { toString(): string }) => formatTaka(value.toString(), { symbol: false });

export default async function BillPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { id } = await params;
  const bill = await getBill(prisma, DEFAULT_COMPANY_ID, id);
  if (!bill) notFound();
  if (bill.isOpening) {
    return (
      <OpeningDocument
        kind="bill"
        number={bill.number}
        party={bill.supplier.name}
        partyHref={`/suppliers/${bill.supplierId}`}
        date={bill.date}
        dueDate={bill.dueDate}
        rows={[
          ["Still owed at go-live", formatTaka(bill.total.toString())],
          ...(bill.foreignTotal ? ([[`In ${bill.currency}`, `${formatTaka(bill.foreignTotal.toString(), { symbol: false })} at ${bill.fxRate.toString()}`]] as [string, string][]) : []),
          ["Project", bill.project ? `${bill.project.code} ${bill.project.name}` : "—"],
        ]}
        voucher={bill.voucher}
        status={bill.status}
      />
    );
  }

  const posted = bill.status === "POSTED";
  const foreign = bill.currency !== "BDT";
  const claimable = inputVatClaimable(bill.supplier, bill.supplierInvoiceNo);
  const landed = foreign && posted ? await landedCostSummary(prisma, DEFAULT_COMPANY_ID, bill.id) : null;
  const canDraft = can(user.roles, "documents.draft");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 print:hidden">
        <Link href="/bills" className="text-sm text-slate-600 underline">
          ← Bills
        </Link>
        {bill.voucher && (
          <Link href={`/vouchers/${bill.voucher.id}`} className="text-sm text-slate-600 underline">
            Purchase voucher {bill.voucher.number}
          </Link>
        )}
      </div>

      {!posted && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {bill.status === "DRAFT" ? "Draft: not in the books until it is posted." : "Cancelled: this bill was never posted."}
        </p>
      )}

      <article className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 print:border-0 print:p-0">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <CompanyLogo size={48} />
            <div>
              <h1 className="text-xl font-semibold">Purchase bill {posted ? bill.number : "(draft)"}</h1>
              <p className="text-sm text-slate-600">{bill.company.name}</p>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
            <dt className="text-slate-500">Bill date</dt>
            <dd className="tabular-nums">{formatDate(fromDbDate(bill.date))}</dd>
            <dt className="text-slate-500">Due date</dt>
            <dd className="tabular-nums">{bill.dueDate ? formatDate(fromDbDate(bill.dueDate)) : "None"}</dd>
            {foreign && (
              <>
                <dt className="text-slate-500">Exchange rate</dt>
                <dd className="tabular-nums">
                  ৳{Number(bill.fxRate.toString())} per {bill.currency}
                </dd>
              </>
            )}
          </dl>
        </header>

        <div className="grid gap-4 text-sm sm:grid-cols-2">
          <section>
            <h2 className="text-xs font-semibold text-slate-500">Supplier</h2>
            <p className="font-medium">
              <Link href={`/suppliers/${bill.supplier.id}`} className="hover:underline print:no-underline">
                {bill.supplier.name}
              </Link>
            </p>
            <p className="whitespace-pre-line text-slate-700">{bill.supplier.address}</p>
            {!bill.supplier.isForeign && <p>BIN: {bill.supplier.bin ?? "None"}</p>}
          </section>
          <section>
            <h2 className="text-xs font-semibold text-slate-500">{foreign ? "Their invoice" : "Their Mushak 6.3"}</h2>
            <p className="font-medium">{bill.supplierInvoiceNo ?? "Not entered"}</p>
            {!foreign && (
              <p className={claimable ? "text-green-700" : "text-amber-800"}>
                {claimable ? "Input VAT claimed" : "VAT added to the cost (no BIN or Mushak 6.3 number)"}
              </p>
            )}
            {bill.importBill && (
              <p className="mt-1">
                Landed cost for{" "}
                <Link href={`/bills/${bill.importBill.id}`} className="font-medium hover:underline">
                  {bill.importBill.number}
                </Link>{" "}
                ({bill.importBill.supplier.name})
              </p>
            )}
            {bill.project && (
              <p className="mt-1">
                Project:{" "}
                <Link href={`/projects/${bill.project.id}`} className="hover:underline">
                  {bill.project.code} {bill.project.name}
                </Link>
              </p>
            )}
          </section>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-sm">
            <thead>
              <tr className="border-y border-slate-300 bg-slate-50 text-left text-xs text-slate-600">
                <th className="px-2 py-2">Sl.</th>
                <th className="px-2 py-2">Description</th>
                <th className="px-2 py-2">Account</th>
                <th className="px-2 py-2 text-right">Qty</th>
                <th className="px-2 py-2 text-right">Unit price {foreign ? bill.currency : "৳"}</th>
                {!foreign && <th className="px-2 py-2 text-right">VAT ৳</th>}
                <th className="px-2 py-2 text-right">Total {foreign ? bill.currency : "৳"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {bill.lines.map((line) => (
                <tr key={line.id}>
                  <td className="px-2 py-2 tabular-nums">{line.lineNo}</td>
                  <td className="px-2 py-2">
                    {line.description}
                    {line.costType && <span className="text-xs text-slate-500"> · {line.costType.replaceAll("_", " ").toLowerCase()}</span>}
                    {line.project && <span className="text-xs text-slate-500"> · {line.project.code}</span>}
                  </td>
                  <td className="px-2 py-2 text-slate-600">
                    {line.expenseAccount.code} {line.expenseAccount.name}
                  </td>
                  <td className="px-2 py-2 text-right tabular-nums">{Number(line.quantity.toString())}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{money(line.unitPrice)}</td>
                  {!foreign && (
                    <td className="px-2 py-2 text-right tabular-nums">
                      {money(line.vatAmount)}
                      {line.vatRate && <span className="block text-xs text-slate-500">{Number(line.vatRate.rate.toString())}%</span>}
                    </td>
                  )}
                  <td className="px-2 py-2 text-right tabular-nums">{money(line.lineTotal)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-slate-300 text-sm">
              {foreign && bill.foreignTotal && (
                <tr>
                  <td colSpan={5} className="px-2 py-1 text-right text-slate-500">
                    Total in {bill.currency}
                  </td>
                  <td className="px-2 py-1 text-right tabular-nums">{money(bill.foreignTotal)}</td>
                </tr>
              )}
              <tr>
                <td colSpan={foreign ? 5 : 6} className="px-2 py-1 text-right text-slate-500">
                  Value ৳
                </td>
                <td className="px-2 py-1 text-right tabular-nums">{money(bill.subtotal)}</td>
              </tr>
              {!foreign && (
                <tr>
                  <td colSpan={6} className="px-2 py-1 text-right text-slate-500">
                    VAT ৳
                  </td>
                  <td className="px-2 py-1 text-right tabular-nums">{money(bill.vatTotal)}</td>
                </tr>
              )}
              <tr className="font-semibold">
                <td colSpan={foreign ? 5 : 6} className="px-2 py-1 text-right">
                  Payable ৳
                </td>
                <td className="px-2 py-1 text-right tabular-nums">{money(bill.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        {bill.notes && <p className="text-sm text-slate-600">{bill.notes}</p>}
        <p className="text-xs text-slate-500">Entered by {bill.createdBy.name}.</p>
      </article>

      {(bill.debitNotes.length > 0 || (posted && !foreign && canDraft)) && (
        <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-4 text-sm print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Debit notes</h2>
            {posted && !foreign && canDraft && (
              <Link href={`/debit-notes/new?bill=${bill.id}`} className="text-brand-700 underline">
                New debit note (return, price cut or rise)
              </Link>
            )}
          </div>
          {bill.debitNotes.length === 0 ? (
            <p className="text-slate-600">None.</p>
          ) : (
            <ul className="space-y-1">
              {bill.debitNotes.map((note) => (
                <li key={note.id} className="tabular-nums">
                  <Link href={`/debit-notes/${note.id}`} className="font-medium text-brand-700 underline">
                    {note.status === "POSTED" ? note.number : "Draft"}
                  </Link>{" "}
                  of {formatDate(fromDbDate(note.date))}: {note.direction === "DECREASE" ? "less" : "more"} by {formatTaka(note.total.toString())}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {landed && (
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 print:hidden">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-semibold">Landed cost</h2>
            {canDraft && (
              <Link href={`/bills/new?import=${bill.id}`} className="text-sm text-brand-700 underline">
                Add a landed-cost bill (freight, duty, C&amp;F…)
              </Link>
            )}
          </div>
          <dl className="grid gap-3 text-sm sm:grid-cols-4">
            {[
              ["Equipment value", landed.equipmentValue],
              ["Import costs added", landed.capitalized],
              ["Landed cost", landed.landedTotal],
              ["Import VAT, AT and AIT claimed", landed.taxesClaimed],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-slate-500">{label}</dt>
                <dd className="text-base font-semibold tabular-nums">{formatTaka(value)}</dd>
              </div>
            ))}
          </dl>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-left text-xs">
                <tr>
                  <th className="py-2 pr-2">Item</th>
                  <th className="px-2 py-2 text-right">Qty</th>
                  <th className="px-2 py-2 text-right">Value ৳</th>
                  <th className="px-2 py-2 text-right">Import costs ৳</th>
                  <th className="px-2 py-2 text-right">Landed ৳</th>
                  <th className="py-2 pl-2 text-right">Per unit ৳</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {landed.lines.map((line, i) => (
                  <tr key={i}>
                    <td className="py-2 pr-2">{line.description}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{Number(line.quantity)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatTaka(line.value, { symbol: false })}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatTaka(line.share, { symbol: false })}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatTaka(line.landed, { symbol: false })}</td>
                    <td className="py-2 pl-2 text-right font-medium tabular-nums">{formatTaka(line.perUnit, { symbol: false })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {landed.bills.length > 0 ? (
            <ul className="space-y-1 text-sm">
              {landed.bills.map((b) => (
                <li key={b.id}>
                  <Link href={`/bills/${b.id}`} className="text-brand-700 underline">
                    {b.status === "POSTED" ? b.number : "Draft"}
                  </Link>{" "}
                  {b.supplier}: {formatTaka(b.total)}
                  {b.status !== "POSTED" && <span className="text-xs text-slate-500"> (not counted until posted)</span>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-600">No landed-cost bills yet. Import costs are spread over the items by value.</p>
          )}
        </section>
      )}

      <BillActions
        id={bill.id}
        canEdit={bill.status === "DRAFT" && can(user.roles, "documents.draft")}
        canPost={bill.status === "DRAFT" && can(user.roles, "documents.post")}
      />
      {user.roles.includes("ADMIN") && bill.status === "POSTED" && !bill.isOpening && !foreign && (
        <AdminReopen kind="bill" id={bill.id} today={toBusinessDate()} />
      )}
      {user.roles.includes("ADMIN") && <AdminPurge kind="bill" id={bill.id} label={`bill ${bill.number}`} />}
    </div>
  );
}
