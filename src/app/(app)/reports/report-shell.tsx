import Link from "next/link";
import { PrintButton } from "@/components/ui/print-button";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { formatTaka, toPaisa } from "@/lib/money";

/** "1,20,000.00", "(5,000.00)" for negatives, "—" for zero. */
export function money(value: string | null | undefined) {
  if (value === null || value === undefined) return "";
  return toPaisa(value) === 0n ? "—" : formatTaka(value, { symbol: false, negative: "brackets" });
}

export const th = "px-3 py-2";
export const td = "px-3 py-2";
export const num = "px-3 py-2 text-right tabular-nums";

type Field = "range" | "asOf" | "compareAsOf" | "project" | "party" | "compare" | "account" | "type";

export async function ReportShell({
  title,
  description,
  fields,
  values,
  exportQuery,
  children,
}: {
  title: string;
  description: string;
  fields: Field[];
  values: Record<string, string | boolean | null>;
  exportQuery?: string;
  children: React.ReactNode;
}) {
  const [projects, parties, accounts] = await Promise.all([
    fields.includes("project")
      ? prisma.project.findMany({ where: { companyId: DEFAULT_COMPANY_ID }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } })
      : [],
    fields.includes("party")
      ? prisma.party.findMany({ where: { companyId: DEFAULT_COMPANY_ID }, orderBy: { name: "asc" }, select: { id: true, name: true } })
      : [],
    fields.includes("account")
      ? prisma.account.findMany({ where: { companyId: DEFAULT_COMPANY_ID, isGroup: false }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true } })
      : [],
  ]);
  const input = "mt-1 block rounded-lg border border-slate-300 px-2 py-1.5 text-sm";
  const label = "text-sm font-medium text-slate-700";
  const text = (key: string) => (typeof values[key] === "string" ? (values[key] as string) : "");

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/reports" className="text-sm text-slate-600 underline print:hidden">
            ← Reports
          </Link>
          <h1 className="mt-2 text-2xl font-semibold">{title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">{description}</p>
        </div>
        <div className="flex gap-2 print:hidden">
          {exportQuery && (
            <>
              <a
                href={`/reports/export?${exportQuery}&format=xlsx`}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Download Excel
              </a>
              <a href={`/reports/export?${exportQuery}&format=csv`} className="self-center text-sm text-slate-600 underline">
                CSV
              </a>
            </>
          )}
          <PrintButton label="Print or save as PDF" />
        </div>
      </header>

      <form method="get" className="flex flex-wrap items-end gap-3 print:hidden">
        {fields.includes("account") && (
          <label className={label}>
            Account
            <select name="account" defaultValue={text("account")} className={`${input} max-w-xs`}>
              <option value="">Choose…</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} {a.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {fields.includes("range") && (
          <>
            <label className={label}>
              From
              <input type="date" name="from" defaultValue={text("from")} className={input} />
            </label>
            <label className={label}>
              To
              <input type="date" name="to" defaultValue={text("to")} className={input} />
            </label>
          </>
        )}
        {fields.includes("asOf") && (
          <label className={label}>
            On
            <input type="date" name="asOf" defaultValue={text("asOf")} className={input} />
          </label>
        )}
        {fields.includes("compareAsOf") && (
          <label className={label}>
            Compare with
            <input type="date" name="compareAsOf" defaultValue={text("compareAsOf")} className={input} />
          </label>
        )}
        {fields.includes("type") && (
          <label className={label}>
            Voucher type
            <select name="type" defaultValue={text("type")} className={input}>
              <option value="">All</option>
              {["PAYMENT", "RECEIPT", "JOURNAL", "CONTRA", "SALES", "PURCHASE", "CREDIT_NOTE", "DEBIT_NOTE"].map((t) => (
                <option key={t} value={t}>
                  {t.replace("_", " ").toLowerCase().replace(/^./, (c) => c.toUpperCase())}
                </option>
              ))}
            </select>
          </label>
        )}
        {fields.includes("project") && (
          <label className={label}>
            Project
            <select name="project" defaultValue={text("project")} className={`${input} max-w-[14rem]`}>
              <option value="">All projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {fields.includes("party") && (
          <label className={label}>
            Customer, supplier or employee
            <select name="party" defaultValue={text("party")} className={`${input} max-w-[14rem]`}>
              <option value="">Everyone</option>
              {parties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {fields.includes("compare") && (
          <label className="flex items-center gap-2 pb-2 text-sm text-slate-700">
            <input type="checkbox" name="compare" value="1" defaultChecked={values.compare === true} /> Compare with the period before
          </label>
        )}
        <button type="submit" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
          Show
        </button>
      </form>

      {children}
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return <p className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">{text}</p>;
}
