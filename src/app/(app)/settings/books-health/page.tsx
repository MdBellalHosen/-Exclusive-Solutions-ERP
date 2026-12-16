import type { Metadata } from "next";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { formatTaka } from "@/lib/money";
import { requirePermission } from "@/lib/session";
import { checkBooks } from "@/modules/ledger/integrity";

export const metadata: Metadata = { title: "Books health" };
export const dynamic = "force-dynamic";

const KIND_LABELS = { TOTALS: "Totals", VOUCHER: "Voucher", MONTHLY: "Monthly summary" } as const;

export default async function BooksHealthPage() {
  await requirePermission("audit.view");
  const result = await checkBooks(prisma, DEFAULT_COMPANY_ID);
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-semibold">Books health</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          Checked each time this page opens, and every night at 2 am, when Admins get an email if anything is wrong: total debits equal
          total credits, every posted voucher balances, and the monthly summary used by reports agrees with the ledger.
        </p>
      </header>
      <section className={`rounded-lg border p-4 ${result.healthy ? "border-green-200 bg-green-50" : "border-red-200 bg-red-50"}`}>
        <p className="text-lg font-semibold">{result.healthy ? "The books are in order." : `${result.problems.length} problems found.`}</p>
        <p className="mt-1 text-sm text-slate-700">
          {result.vouchers} posted vouchers, {result.entries} ledger entries. Debits {formatTaka(result.debit)}, credits {formatTaka(result.credit)}.
        </p>
      </section>
      {!result.healthy && (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white text-sm">
          {result.problems.map((p, i) => (
            <li key={i} className="px-4 py-2">
              <span className="mr-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">{KIND_LABELS[p.kind]}</span>
              {p.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
