import type { Metadata } from "next";
import { NAV_ITEMS } from "@/lib/navigation";

export const metadata: Metadata = { title: "Dashboard" };

// The dashboard cards from the PRD; figures arrive with the reports stage.
const CARDS = [
  { title: "Cash, bank and wallets", note: "Balances today" },
  { title: "Receivables due", note: "Next 7 days" },
  { title: "Payables due", note: "Next 7 days" },
  { title: "This month", note: "Income against expenses" },
];

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string }>;
}) {
  const { denied } = await searchParams;
  const upcoming = NAV_ITEMS.filter((item) => !item.available);

  return (
    <div className="space-y-8">
      {denied && (
        <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Your role does not have access to that page. Ask an Admin if you need it.
        </p>
      )}
      <header>
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <p className="mt-1 text-sm text-slate-600">
          The Phase 1 Accounts module is being built. Figures appear here as each stage is
          finished.
        </p>
      </header>

      <section aria-label="Key figures" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {CARDS.map((card) => (
          <div key={card.title} className="rounded-lg border border-slate-200 bg-white p-5">
            <p className="text-sm font-medium text-slate-600">{card.title}</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums text-slate-400">৳ —</p>
            <p className="mt-1 text-xs text-slate-500">{card.note}</p>
          </div>
        ))}
      </section>

      <section aria-labelledby="coming-next">
        <h2 id="coming-next" className="text-lg font-semibold">
          Coming next
        </h2>
        <ul className="mt-3 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {upcoming.map((item) => (
            <li key={item.href} className="flex items-center justify-between px-4 py-3 text-sm">
              <span>{item.label}</span>
              <span className="text-slate-500">{item.stage}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
