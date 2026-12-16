import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { formatTaka, fromPaisa, toPaisa } from "@/lib/money";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";
import { postingAccounts } from "@/modules/ledger/queries";
import { openingStatus } from "@/modules/setup/opening-documents";
import { OpeningBalancesForm } from "./opening-balances-form";
import { OpeningAdvanceForm, OpeningBillForm, OpeningInvoiceForm, RemoveOpeningButton } from "./opening-document-forms";

export const metadata: Metadata = { title: "Opening balances" };

const TABS = {
  invoices: "1. Unpaid customer invoices",
  bills: "2. Unpaid supplier bills",
  advances: "3. Advances",
  accounts: "4. Account balances",
} as const;
type Tab = keyof typeof TABS;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const th = "px-3 py-2";
const td = "px-3 py-2";
const num = "px-3 py-2 text-right tabular-nums";

export default async function OpeningBalancesPage({ searchParams }: { searchParams: Promise<{ tab?: string; date?: string }> }) {
  const user = await requirePermission("documents.post");
  const query = await searchParams;
  const tab: Tab = query.tab && query.tab in TABS ? (query.tab as Tab) : "invoices";
  const status = await openingStatus(prisma, DEFAULT_COMPANY_ID);
  const goLiveDate = status.journal ? fromDbDate(status.journal.date) : query.date && ISO.test(query.date) ? query.date : toBusinessDate();
  const clearing = toPaisa(status.clearingBalance);
  const isAdmin = can(user.roles, "settings.manage");

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Opening balances</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          Bring the old books over on the go-live day. Enter what customers and suppliers still owe document by document, and
          advances by person, so receipts, payments and aging work from the first day. Then enter every other account&apos;s
          balance. Each step posts against 3900 Opening balances clearing, which must end at zero.
        </p>
      </header>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-sm text-slate-500">Go-live date</p>
          <p className="mt-1 text-lg font-semibold">{formatDate(goLiveDate)}</p>
          {!status.journal && (
            <form method="get" className="mt-2 flex gap-2">
              <input type="hidden" name="tab" value={tab} />
              <input type="date" name="date" defaultValue={goLiveDate} className="rounded-md border border-slate-300 px-2 py-1 text-sm" />
              <button type="submit" className="rounded-md border border-slate-300 px-2 py-1 text-sm">
                Use
              </button>
            </form>
          )}
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-sm text-slate-500">Customers owe</p>
          <p className="mt-1 text-lg font-semibold tabular-nums">{formatTaka(status.totals.invoices)}</p>
          <p className="text-xs text-slate-500">{status.invoices.length} invoices, retention included</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-sm text-slate-500">We owe suppliers</p>
          <p className="mt-1 text-lg font-semibold tabular-nums">{formatTaka(status.totals.bills)}</p>
          <p className="text-xs text-slate-500">{status.bills.length} bills</p>
        </div>
        <div className={`rounded-lg border p-4 ${clearing === 0n ? "border-green-200 bg-green-50" : "border-amber-200 bg-amber-50"}`}>
          <p className="text-sm text-slate-600">3900 Opening balances clearing</p>
          <p className="mt-1 text-lg font-semibold tabular-nums">{formatTaka(status.clearingBalance, { negative: "brackets" })}</p>
          <p className="text-xs text-slate-600">
            {clearing === 0n
              ? status.journal
                ? "At zero: the old books are fully brought over."
                : "Nothing brought over yet."
              : status.journal
                ? "Not zero. Reverse the account balances voucher and post it again so it carries this amount."
                : "Carried into step 4, where it balances the account journal."}
          </p>
        </div>
      </section>

      <nav aria-label="Steps" className="flex flex-wrap gap-2">
        {(Object.keys(TABS) as Tab[]).map((key) => (
          <Link
            key={key}
            href={`/settings/opening-balances?tab=${key}${status.journal ? "" : `&date=${goLiveDate}`}`}
            className={`rounded-full px-3 py-1 text-sm ${tab === key ? "bg-slate-900 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200"}`}
          >
            {TABS[key]}
          </Link>
        ))}
      </nav>

      {tab === "invoices" && <InvoicesTab goLiveDate={goLiveDate} status={status} />}
      {tab === "bills" && <BillsTab goLiveDate={goLiveDate} status={status} />}
      {tab === "advances" && <AdvancesTab goLiveDate={goLiveDate} status={status} />}
      {tab === "accounts" &&
        (status.journal ? (
          <p className="rounded-lg border border-slate-200 bg-white px-5 py-4 text-sm">
            Account balances were posted on {formatDate(fromDbDate(status.journal.date))} as{" "}
            <Link href={`/vouchers/${status.journal.id}`} className="font-medium text-brand-700 underline">
              {status.journal.number}
            </Link>
            . To change them, reverse that voucher, then enter them again here.
          </p>
        ) : isAdmin ? (
          <OpeningBalancesForm
            accounts={(await postingAccounts(prisma, DEFAULT_COMPANY_ID)).filter((a) => !a.partyKept)}
            defaultDate={goLiveDate}
            clearing={status.clearingAccountId ? { accountId: status.clearingAccountId, balance: status.clearingBalance } : null}
          />
        ) : (
          <p className="rounded-lg border border-slate-200 bg-white px-5 py-4 text-sm text-slate-600">An Admin enters the account balances.</p>
        ))}
    </div>
  );
}

type Status = Awaited<ReturnType<typeof openingStatus>>;

async function projectOptions() {
  const projects = await prisma.project.findMany({ where: { companyId: DEFAULT_COMPANY_ID }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } });
  return projects.map((p) => ({ id: p.id, label: `${p.code} ${p.name}` }));
}

async function InvoicesTab({ goLiveDate, status }: { goLiveDate: string; status: Status }) {
  const [customers, projects] = await Promise.all([
    prisma.party.findMany({ where: { companyId: DEFAULT_COMPANY_ID, isCustomer: true, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    projectOptions(),
  ]);
  return (
    <div className="space-y-4">
      <OpeningInvoiceForm goLiveDate={goLiveDate} customers={customers.map((c) => ({ id: c.id, label: c.name }))} projects={projects} />
      <List
        empty="No unpaid customer invoices brought forward yet."
        head={["Invoice", "Customer", "Date", "Due", "Owed ৳", "Retention ৳"]}
        rows={status.invoices.map((i) => ({
          key: i.id,
          voucherId: i.voucherId,
          cells: [
            <Link key="n" href={`/invoices/${i.id}`} className="text-brand-700 hover:underline">
              {i.number}
            </Link>,
            `${i.customer.name}${i.project ? ` · ${i.project.code}` : ""}`,
            formatDate(fromDbDate(i.date)),
            i.dueDate ? formatDate(fromDbDate(i.dueDate)) : "—",
          ],
          amounts: [
            formatTaka(fromPaisa(toPaisa(i.total.toString()) - toPaisa(i.retentionAmount.toString())), { symbol: false }),
            formatTaka(i.retentionAmount.toString(), { symbol: false }),
          ],
        }))}
      />
    </div>
  );
}

async function BillsTab({ goLiveDate, status }: { goLiveDate: string; status: Status }) {
  const [suppliers, projects] = await Promise.all([
    prisma.party.findMany({
      where: { companyId: DEFAULT_COMPANY_ID, isSupplier: true, active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, currency: true, isForeign: true },
    }),
    projectOptions(),
  ]);
  return (
    <div className="space-y-4">
      <OpeningBillForm
        goLiveDate={goLiveDate}
        suppliers={suppliers.map((s) => ({ id: s.id, label: s.isForeign && s.currency !== "BDT" ? `${s.name} (${s.currency})` : s.name, currency: s.isForeign ? s.currency : "BDT" }))}
        projects={projects}
      />
      <List
        empty="No unpaid supplier bills brought forward yet."
        head={["Bill", "Supplier", "Date", "Due", "Owed ৳", "Foreign"]}
        rows={status.bills.map((b) => ({
          key: b.id,
          voucherId: b.voucherId,
          cells: [
            <Link key="n" href={`/bills/${b.id}`} className="text-brand-700 hover:underline">
              {b.number}
            </Link>,
            `${b.supplier.name}${b.project ? ` · ${b.project.code}` : ""}`,
            formatDate(fromDbDate(b.date)),
            b.dueDate ? formatDate(fromDbDate(b.dueDate)) : "—",
          ],
          amounts: [formatTaka(b.total.toString(), { symbol: false }), b.foreignTotal ? `${b.currency} ${formatTaka(b.foreignTotal.toString(), { symbol: false })}` : ""],
        }))}
      />
    </div>
  );
}

async function AdvancesTab({ goLiveDate, status }: { goLiveDate: string; status: Status }) {
  const parties = await prisma.party.findMany({
    where: { companyId: DEFAULT_COMPANY_ID, active: true, OR: [{ isCustomer: true }, { isSupplier: true }, { isEmployee: true }] },
    orderBy: { name: "asc" },
    select: { id: true, name: true, isCustomer: true, isSupplier: true, isEmployee: true },
  });
  const pick = (flag: "isCustomer" | "isSupplier" | "isEmployee") => parties.filter((p) => p[flag]).map((p) => ({ id: p.id, label: p.name }));
  return (
    <div className="space-y-4">
      <OpeningAdvanceForm goLiveDate={goLiveDate} parties={{ CUSTOMER: pick("isCustomer"), SUPPLIER: pick("isSupplier"), STAFF: pick("isEmployee") }} />
      <List
        empty="No advances brought forward yet."
        head={["Voucher", "Details", "Amount ৳"]}
        rows={status.advances.map((a) => ({
          key: a.id,
          voucherId: a.id,
          cells: [
            <Link key="n" href={`/vouchers/${a.id}`} className="text-brand-700 hover:underline">
              {a.number}
            </Link>,
            a.narration ?? "",
          ],
          amounts: [formatTaka(a.totalAmount.toString(), { symbol: false })],
        }))}
      />
    </div>
  );
}

function List({
  head,
  rows,
  empty,
}: {
  head: string[];
  rows: { key: string; voucherId: string | null; cells: React.ReactNode[]; amounts: string[] }[];
  empty: string;
}) {
  if (rows.length === 0) {
    return <p className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-6 text-center text-sm text-slate-500">{empty}</p>;
  }
  const textColumns = head.length - rows[0].amounts.length;
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
      <table className="w-full min-w-[720px] text-sm">
        <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
          <tr>
            {head.map((h, i) => (
              <th key={h} className={i >= textColumns ? `${th} text-right` : th}>
                {h}
              </th>
            ))}
            <th className={th} />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((row) => (
            <tr key={row.key}>
              {row.cells.map((cell, i) => (
                <td key={i} className={td}>
                  {cell}
                </td>
              ))}
              {row.amounts.map((amount, i) => (
                <td key={`a${i}`} className={num}>
                  {amount}
                </td>
              ))}
              <td className={`${td} text-right`}>{row.voucherId && <RemoveOpeningButton voucherId={row.voucherId} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
