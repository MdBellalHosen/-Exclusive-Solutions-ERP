import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PrintButton } from "@/components/ui/print-button";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { formatTaka, toPaisa } from "@/lib/money";
import { canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import type { ReturnLine } from "@/lib/vat-return";
import { purchaseBook, salesBook, vatReturn, withholdingRegister } from "@/modules/tax/books";
import { TAX_BOOKS, type TaxBook } from "@/modules/tax/export";

export const metadata: Metadata = { title: "VAT & tax" };

const TABS: Record<TaxBook, string> = {
  return: "VAT return (9.1)",
  sales: "Sales book (6.2)",
  purchases: "Purchase book (6.1)",
  vds: "VDS register",
  "income-tax": "Income tax register",
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const amount = (value: string | null) => (value === null ? "" : toPaisa(value) === 0n ? "—" : formatTaka(value, { symbol: false }));
const th = "px-3 py-2";
const td = "px-3 py-2";
const num = "px-3 py-2 text-right tabular-nums";

export default async function TaxPage({
  searchParams,
}: {
  searchParams: Promise<{ book?: string; month?: string; from?: string; to?: string }>;
}) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const query = await searchParams;
  const book: TaxBook = (TAX_BOOKS as readonly string[]).includes(query.book ?? "") ? (query.book as TaxBook) : "return";
  const today = toBusinessDate();
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(query.month ?? "") ? query.month! : today.slice(0, 7);
  let from = query.from && ISO.test(query.from) ? query.from : `${today.slice(0, 7)}-01`;
  let to = query.to && ISO.test(query.to) ? query.to : today;
  if (from > to) [from, to] = [to, from];
  const exportHref = `/tax/export?book=${book}&month=${month}&from=${from}&to=${to}`;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">VAT &amp; tax</h1>
          <p className="mt-1 text-sm text-slate-600">
            Books and return figures worked out from posted invoices, credit notes, bills, debit notes, receipts and
            payments. Check them with your VAT consultant before filing on the NBR portal.
          </p>
        </div>
        <div className="flex gap-2 print:hidden">
          <a href={`${exportHref}&format=xlsx`} className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            Download Excel
          </a>
          <a href={`${exportHref}&format=csv`} className="self-center text-sm text-slate-600 underline">
            CSV
          </a>
          <PrintButton label="Print or save as PDF" />
        </div>
      </header>

      <nav aria-label="Books" className="flex flex-wrap gap-2 print:hidden">
        {TAX_BOOKS.map((key) => (
          <Link
            key={key}
            href={`/tax?book=${key}&month=${month}&from=${from}&to=${to}`}
            className={`rounded-full px-3 py-1 text-sm ${book === key ? "bg-slate-900 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"}`}
          >
            {TABS[key]}
          </Link>
        ))}
      </nav>

      <form method="get" className="flex flex-wrap items-end gap-3 print:hidden">
        <input type="hidden" name="book" value={book} />
        {book === "return" ? (
          <label className="text-sm font-medium text-slate-700">
            Tax period
            <input type="month" name="month" defaultValue={month} className="mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
          </label>
        ) : (
          <>
            <label className="text-sm font-medium text-slate-700">
              From
              <input type="date" name="from" defaultValue={from} className="mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            </label>
            <label className="text-sm font-medium text-slate-700">
              To
              <input type="date" name="to" defaultValue={to} className="mt-1 block rounded-md border border-slate-300 px-2 py-1.5 text-sm" />
            </label>
          </>
        )}
        <button type="submit" className="rounded-md border border-slate-300 bg-white px-3 py-2 text-sm">
          Show
        </button>
      </form>

      {book === "return" && <ReturnView month={month} />}
      {book === "sales" && <SalesView from={from} to={to} />}
      {book === "purchases" && <PurchasesView from={from} to={to} />}
      {(book === "vds" || book === "income-tax") && <RegisterView kind={book === "vds" ? "VDS" : "INCOME_TAX"} from={from} to={to} />}
    </div>
  );
}

function NoteTable({ title, lines, sd = false, value = true }: { title: string; lines: ReturnLine[]; sd?: boolean; value?: boolean }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="w-full min-w-[640px] text-sm">
        <caption className="border-b border-slate-200 bg-slate-50 px-3 py-2 text-left text-sm font-semibold">{title}</caption>
        <thead className="text-left text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className={`${th} w-14`}>Note</th>
            <th className={th}>Item</th>
            {value && <th className={`${th} text-right`}>Value ৳</th>}
            {sd && <th className={`${th} text-right`}>SD ৳</th>}
            <th className={`${th} text-right`}>VAT ৳</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {lines.map((line) => {
            const total = [9, 23, 28, 33].includes(line.note);
            return (
              <tr key={line.note} className={total ? "bg-slate-50 font-medium" : ""}>
                <td className={`${td} tabular-nums text-slate-500`}>{line.note}</td>
                <td className={td}>{line.label}</td>
                {value && <td className={num}>{amount(line.value)}</td>}
                {sd && <td className={num}>{amount(line.sd)}</td>}
                <td className={num}>{amount(line.vat)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

async function ReturnView({ month }: { month: string }) {
  const r = await vatReturn(prisma, DEFAULT_COMPANY_ID, month);
  const net = toPaisa(r.netPayable);
  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600">
        {r.label}: {r.counts.invoices} invoices, {r.counts.creditNotes} credit notes, {r.counts.bills} bills and {r.counts.debitNotes} debit
        notes posted.
      </p>
      <div className={`rounded-lg border p-4 ${net > 0n ? "border-amber-200 bg-amber-50" : "border-green-200 bg-green-50"}`}>
        <p className="text-sm text-slate-700">Note 34: net payable VAT for {r.label}</p>
        <p className="mt-1 text-2xl font-semibold tabular-nums">{formatTaka(net < 0n ? r.netPayable.slice(1) : r.netPayable)}</p>
        <p className="mt-1 text-xs text-slate-600">
          {net > 0n
            ? "Payable before any closing balance from earlier returns, which the NBR portal applies (notes 35 onward)."
            : net < 0n
              ? "More input credit than output VAT this month: it carries forward as a closing balance on the portal."
              : "Nothing payable for the month."}
        </p>
      </div>
      <NoteTable title="Part 3: Supplies (output tax)" lines={r.supplies} sd />
      <NoteTable title="Part 4: Purchases (input tax)" lines={r.purchases} />
      <div className="grid gap-4 lg:grid-cols-2">
        <NoteTable title="Part 5: Increasing adjustments" lines={r.increasing} value={false} />
        <NoteTable title="Part 6: Decreasing adjustments" lines={r.decreasing} value={false} />
      </div>
      {r.waitingForCertificate.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-medium">VDS deducted by customers without a Mushak 6.6 certificate yet</p>
          <p className="mt-1">
            These are left out of note 29 until the certificate number is entered on the receipt. A certificate can be adjusted in the month it
            arrives or the next three.
          </p>
          <ul className="mt-2 list-disc pl-5">
            {r.waitingForCertificate.map((w) => (
              <li key={`${w.voucherId}-${w.invoice}`}>
                {formatDate(fromDbDate(w.date))} ·{" "}
                <Link href={`/vouchers/${w.voucherId}`} className="underline">
                  {w.voucher}
                </Link>{" "}
                · {w.customer} · {w.invoice} · {formatTaka(w.amount)}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-slate-500">
        Zero-rated sales are shown as deemed exports (note 2). A supplier&apos;s credit note is shown in note 27 and their debit note in note
        32. Notes 25 and 26 and supplementary duty are not used yet.
      </p>
    </div>
  );
}

async function SalesView({ from, to }: { from: string; to: string }) {
  const { rows, totals } = await salesBook(prisma, DEFAULT_COMPANY_ID, from, to);
  if (rows.length === 0) return <Empty text="No invoices or credit notes posted in this period." />;
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="w-full min-w-[1100px] text-sm">
        <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className={th}>Date</th>
            <th className={th}>Document</th>
            <th className={th}>Customer</th>
            <th className={th}>Description</th>
            <th className={`${th} text-right`}>Value ৳</th>
            <th className={`${th} text-right`}>VAT ৳</th>
            <th className={`${th} text-right`}>Total ৳</th>
            <th className={`${th} text-right`}>VDS deducted ৳</th>
            <th className={th}>6.6 received</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => (
            <tr key={`${r.kind}-${r.id}`} className={r.kind === "CREDIT_NOTE" ? "text-red-800" : ""}>
              <td className={`${td} tabular-nums`}>{formatDate(fromDbDate(r.date))}</td>
              <td className={td}>
                <Link href={r.kind === "INVOICE" ? `/invoices/${r.id}` : `/credit-notes/${r.id}`} className="text-brand-700 hover:underline">
                  {r.number}
                </Link>
                {r.mushakNumber && <span className="block text-xs text-slate-500">{r.kind === "INVOICE" ? "6.3" : "6.7"} {r.mushakNumber}</span>}
                {r.against && <span className="block text-xs text-slate-500">on {r.against}</span>}
              </td>
              <td className={td}>
                {r.customer}
                {r.bin ? <span className="block text-xs text-slate-500">BIN {r.bin}</span> : <span className="block text-xs text-amber-700">No BIN</span>}
              </td>
              <td className={`${td} text-slate-600`}>{r.description}</td>
              <td className={num}>{amount(r.value)}</td>
              <td className={num}>{amount(r.vat)}</td>
              <td className={num}>{amount(r.total)}</td>
              <td className={num}>{amount(r.vdsDeducted)}</td>
              <td className={`${td} text-xs`}>
                {r.certificates.join(", ") || (toPaisa(r.vdsDeducted) !== 0n ? <span className="text-amber-700">Missing</span> : "")}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-slate-200 bg-slate-50 font-medium">
          <tr>
            <td className={td} colSpan={4}>
              {rows.length} documents
            </td>
            <td className={num}>{amount(totals.value)}</td>
            <td className={num}>{amount(totals.vat)}</td>
            <td className={num}>{amount(totals.total)}</td>
            <td className={num}>{amount(totals.vdsDeducted)}</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

async function PurchasesView({ from, to }: { from: string; to: string }) {
  const { rows, totals } = await purchaseBook(prisma, DEFAULT_COMPANY_ID, from, to);
  if (rows.length === 0) return <Empty text="No bills or debit notes posted in this period." />;
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full min-w-[1150px] text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className={th}>Date</th>
              <th className={th}>Document</th>
              <th className={th}>Supplier</th>
              <th className={th}>Description</th>
              <th className={`${th} text-right`}>Value ৳</th>
              <th className={`${th} text-right`}>VAT ৳</th>
              <th className={`${th} text-right`}>AT ৳</th>
              <th className={th}>Credit</th>
              <th className={`${th} text-right`}>VDS withheld ৳</th>
              <th className={th}>6.6 issued</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={`${r.kind}-${r.id}`}>
                <td className={`${td} tabular-nums`}>{formatDate(fromDbDate(r.date))}</td>
                <td className={td}>
                  <Link href={r.kind === "BILL" ? `/bills/${r.id}` : `/debit-notes/${r.id}`} className="text-brand-700 hover:underline">
                    {r.number}
                  </Link>
                  {r.supplierDocNo && <span className="block text-xs text-slate-500">Supplier&apos;s no. {r.supplierDocNo}</span>}
                </td>
                <td className={td}>
                  {r.supplier}
                  {r.imported && <span className="ml-1 text-xs text-slate-500">(import)</span>}
                  {r.bin && <span className="block text-xs text-slate-500">BIN {r.bin}</span>}
                </td>
                <td className={`${td} text-slate-600`}>{r.description}</td>
                <td className={num}>{amount(r.value)}</td>
                <td className={num}>{amount(r.vat)}</td>
                <td className={num}>{amount(r.advanceTax)}</td>
                <td className={`${td} text-xs`}>{toPaisa(r.vat) === 0n ? "" : r.claimable ? "Claimed" : <span className="text-amber-700">Not claimable</span>}</td>
                <td className={num}>{amount(r.vdsWithheld)}</td>
                <td className={`${td} text-xs`}>{r.certificates.join(", ")}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-slate-200 bg-slate-50 font-medium">
            <tr>
              <td className={td} colSpan={4}>
                {rows.length} documents · input VAT claimed {formatTaka(totals.claimableVat)}
              </td>
              <td className={num}>{amount(totals.value)}</td>
              <td className={num}>{amount(totals.vat)}</td>
              <td className={num}>{amount(totals.advanceTax)}</td>
              <td />
              <td className={num}>{amount(totals.vdsWithheld)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="text-xs text-slate-500">
        Input VAT is claimed when the supplier has a BIN and their Mushak 6.3 number is on the bill; import VAT is always claimed.
      </p>
    </div>
  );
}

async function RegisterView({ kind, from, to }: { kind: "VDS" | "INCOME_TAX"; from: string; to: string }) {
  const r = await withholdingRegister(prisma, DEFAULT_COMPANY_ID, kind, from, to);
  const vds = kind === "VDS";
  const cards = [
    {
      label: vds ? "VDS to deposit" : "TDS to deposit",
      value: r.toDeposit,
      note: `Withheld from suppliers and not yet paid to the government, on ${formatDate(to)}`,
    },
    {
      label: vds ? "VDS to adjust" : "AIT to claim",
      value: r.toClaim,
      note: vds ? `Deducted by customers, for note 29 of the return, on ${formatDate(to)}` : `Deducted by customers, claimed in the tax return, on ${formatDate(to)}`,
    },
  ];
  const section = (title: string, rows: typeof r.withheld, total: string, party: string, certificate: string | null) => (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <Empty text="None in this period." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className={th}>Date</th>
                <th className={th}>Voucher</th>
                <th className={th}>{party}</th>
                <th className={th}>Document</th>
                <th className={`${th} text-right`}>Amount ৳</th>
                {certificate && <th className={th}>{certificate}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row, i) => (
                <tr key={`${row.voucherId}-${i}`}>
                  <td className={`${td} tabular-nums`}>{formatDate(fromDbDate(row.date))}</td>
                  <td className={td}>
                    <Link href={`/vouchers/${row.voucherId}`} className="text-brand-700 hover:underline">
                      {row.voucher}
                    </Link>
                  </td>
                  <td className={td}>
                    {row.party}
                    {row.taxId && (
                      <span className="block text-xs text-slate-500">
                        {vds ? "BIN" : "TIN"} {row.taxId}
                      </span>
                    )}
                  </td>
                  <td className={td}>{row.document}</td>
                  <td className={num}>{amount(row.amount)}</td>
                  {certificate && <td className={`${td} text-xs`}>{row.certificate ?? <span className="text-amber-700">Missing</span>}</td>}
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-slate-200 bg-slate-50 font-medium">
              <tr>
                <td className={td} colSpan={4}>
                  Total
                </td>
                <td className={num}>{amount(total)}</td>
                {certificate && <td />}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        {cards.map((card) => (
          <div key={card.label} className="rounded-lg border border-slate-200 bg-white p-4">
            <p className="text-sm text-slate-500">{card.label}</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">{formatTaka(card.value)}</p>
            <p className="mt-1 text-xs text-slate-500">{card.note}</p>
          </div>
        ))}
      </div>
      {section(vds ? "VAT we deducted from suppliers" : "Income tax we deducted from suppliers (TDS)", r.withheld, r.totals.withheld, "Supplier", vds ? "Mushak 6.6 issued" : null)}
      {section(vds ? "VAT customers deducted from us" : "Income tax customers deducted from us (AIT)", r.deducted, r.totals.deducted, "Customer", vds ? "Mushak 6.6 received" : null)}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">{text}</p>;
}
