import type { Metadata } from "next";
import Link from "next/link";
import { requireReportReader } from "./guard";

export const metadata: Metadata = { title: "Reports" };

const GROUPS: { title: string; reports: { href: string; name: string; answers: string }[] }[] = [
  {
    title: "Financial statements",
    reports: [
      { href: "/reports/profit-and-loss", name: "Profit and loss", answers: "Did we make money this month or year, overall and by project?" },
      { href: "/reports/balance-sheet", name: "Balance sheet", answers: "What do we own and owe on a date?" },
      { href: "/reports/cash-flow", name: "Cash flow statement", answers: "Where did cash come from and go?" },
      { href: "/reports/trial-balance", name: "Trial balance", answers: "Do the books balance, and what is each account's balance?" },
    ],
  },
  {
    title: "Books and ledgers",
    reports: [
      { href: "/reports/general-ledger", name: "General ledger", answers: "Every entry behind a balance" },
      { href: "/reports/day-book", name: "Day book", answers: "What moved today, voucher by voucher" },
      { href: "/banking", name: "Cash and bank books", answers: "Each cash box, bank account and wallet, day by day" },
      { href: "/reports/expenses", name: "Expenses by category", answers: "Where operating money goes" },
    ],
  },
  {
    title: "Customers, suppliers and projects",
    reports: [
      { href: "/receivables", name: "Receivables aging", answers: "Who owes us, and for how long" },
      { href: "/payables", name: "Payables aging", answers: "Whom we owe, and for how long" },
      { href: "/customers", name: "Customer statements", answers: "Open a customer for their full history to send them" },
      { href: "/suppliers", name: "Supplier statements", answers: "Open a supplier for their full history" },
      { href: "/projects", name: "Project profit and budget", answers: "Which projects are on budget and profitable" },
    ],
  },
  {
    title: "Tax",
    reports: [
      { href: "/tax?book=return", name: "VAT return (Mushak 9.1)", answers: "What to file and pay for the month" },
      { href: "/tax?book=sales", name: "Sales and purchase books", answers: "Mushak 6.2 and 6.1 from posted documents" },
      { href: "/tax?book=vds", name: "VDS and income tax registers", answers: "What to deposit, claim and file" },
    ],
  },
];

export default async function ReportsPage() {
  await requireReportReader();
  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Reports</h1>
        <p className="mt-1 text-sm text-slate-600">
          Every report filters by date and, where it makes sense, by project and party. Each one downloads for Excel and prints to PDF.
        </p>
      </header>
      {GROUPS.map((group) => (
        <section key={group.title} className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">{group.title}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {group.reports.map((report) => (
              <Link key={report.href} href={report.href} className="rounded-lg border border-slate-200 bg-white p-4 hover:border-brand-300 hover:bg-brand-50/40">
                <p className="font-medium text-slate-900">{report.name}</p>
                <p className="mt-1 text-sm text-slate-600">{report.answers}</p>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
