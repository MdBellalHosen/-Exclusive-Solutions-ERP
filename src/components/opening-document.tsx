import Link from "next/link";
import { formatDate, fromDbDate } from "@/lib/dates";

/** An invoice or bill that was unpaid at go-live: shown plainly, since it is not a document of this system. */
export function OpeningDocument({
  kind,
  number,
  party,
  partyHref,
  date,
  dueDate,
  rows,
  voucher,
  status,
}: {
  kind: "invoice" | "bill";
  number: string;
  party: string;
  partyHref: string;
  date: Date;
  dueDate: Date | null;
  rows: [string, string][];
  voucher: { id: string; number: string | null } | null;
  status: string;
}) {
  return (
    <div className="space-y-6">
      <Link href={kind === "invoice" ? "/invoices" : "/bills"} className="text-sm text-slate-600 underline">
        ← {kind === "invoice" ? "Invoices" : "Bills"}
      </Link>
      <article className="space-y-4 rounded-lg border border-slate-200 bg-white p-6">
        <div>
          <p className="text-xs uppercase tracking-wide text-slate-500">Brought forward from the old books</p>
          <h1 className="mt-1 text-2xl font-semibold">{number}</h1>
          {status === "CANCELLED" && <p className="mt-1 text-sm font-medium text-red-700">Removed from the opening balances.</p>}
        </div>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-slate-500">{kind === "invoice" ? "Customer" : "Supplier"}</dt>
            <dd>
              <Link href={partyHref} className="hover:underline">
                {party}
              </Link>
            </dd>
          </div>
          <div>
            <dt className="text-slate-500">Date on the old document</dt>
            <dd>
              {formatDate(fromDbDate(date))}
              {dueDate ? `, due ${formatDate(fromDbDate(dueDate))}` : ""}
            </dd>
          </div>
          {rows.map(([term, value]) => (
            <div key={term}>
              <dt className="text-slate-500">{term}</dt>
              <dd className="tabular-nums">{value}</dd>
            </div>
          ))}
          {voucher && (
            <div>
              <dt className="text-slate-500">Posted as</dt>
              <dd>
                <Link href={`/vouchers/${voucher.id}`} className="text-brand-700 hover:underline">
                  {voucher.number}
                </Link>
              </dd>
            </div>
          )}
        </dl>
        <p className="text-sm text-slate-600">
          Its VAT and income or cost were in the old books, so it stays out of this system&apos;s sales and purchase books and VAT
          return. {kind === "invoice" ? "Receive payment against it as usual." : "Pay it as usual."} To correct it, remove it on the{" "}
          <Link href="/settings/opening-balances" className="underline">
            Opening balances
          </Link>{" "}
          page and enter it again.
        </p>
      </article>
    </div>
  );
}

