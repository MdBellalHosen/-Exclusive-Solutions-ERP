import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate, fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { fiscalYearFor, toBusinessDate } from "@/lib/fiscal-year";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { AddFiscalYearButton, PeriodControls } from "./period-controls";

export const metadata: Metadata = { title: "Periods" };

function dayAfter(isoDate: string): string {
  const next = new Date(`${isoDate}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return next.toISOString().slice(0, 10);
}

export default async function PeriodsPage() {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const isAdmin = can(user.roles, "periods.lock");

  const [company, years] = await Promise.all([
    prisma.company.findUniqueOrThrow({ where: { id: DEFAULT_COMPANY_ID } }),
    prisma.fiscalYear.findMany({
      where: { companyId: DEFAULT_COMPANY_ID },
      orderBy: { startDate: "desc" },
      include: {
        periods: { orderBy: { periodNo: "asc" }, include: { lockedBy: { select: { name: true } } } },
      },
    }),
  ]);

  const latest = years.at(0);
  const nextStart = latest ? dayAfter(fromDbDate(latest.endDate)) : null;
  const nextLabel = nextStart ? fiscalYearFor(nextStart, company.fiscalYearStartMonth).label : null;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Periods</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            Lock a month after month-end close so nothing more can be posted in it. Only an Admin can lock or
            unlock, and unlocking needs a reason, which is kept in the audit log.
          </p>
        </div>
        {isAdmin && nextStart && nextLabel && <AddFiscalYearButton date={nextStart} label={nextLabel} />}
      </header>

      {years.map((year) => (
        <section key={year.id} className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <h2 className="border-b border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold">
            Fiscal year {year.label}{" "}
            <span className="font-normal text-slate-500">
              ({formatDate(fromDbDate(year.startDate))} to {formatDate(fromDbDate(year.endDate))})
            </span>
          </h2>
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-xs">
              <tr>
                <th className="px-4 py-2">Month</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2">Details</th>
                {isAdmin && (
                  <th className="px-4 py-2 text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {year.periods.map((period) => {
                const locked = period.status === "LOCKED";
                return (
                  <tr key={period.id}>
                    <td className="px-4 py-2 font-medium">{period.label}</td>
                    <td className="px-4 py-2">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ring-current/20 ${
                          locked ? "bg-slate-800 text-white" : "bg-green-100 text-green-800"
                        }`}
                      >
                        {locked ? "Locked" : "Open"}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-slate-600">
                      {locked && period.lockedAt
                        ? `Locked by ${period.lockedBy?.name ?? "someone"} on ${formatDate(toBusinessDate(period.lockedAt))}`
                        : period.unlockReason
                          ? `Unlocked: ${period.unlockReason}`
                          : ""}
                    </td>
                    {isAdmin && (
                      <td className="px-4 py-2 text-right">
                        <PeriodControls periodId={period.id} label={period.label} locked={locked} />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
