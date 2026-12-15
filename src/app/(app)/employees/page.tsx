import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { formatTaka, sumAmounts } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { listEmployees } from "@/modules/expenses/employees";
import { AdvanceText } from "./advance-text";
import { AddEmployeeForm } from "./employee-forms";

export const metadata: Metadata = { title: "Employees" };

export default async function EmployeesPage() {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const editable = can(user.roles, "documents.draft");
  const [employees, logins] = await Promise.all([
    listEmployees(prisma, DEFAULT_COMPANY_ID),
    editable
      ? prisma.user.findMany({
          where: { active: true, roles: { some: { companyId: DEFAULT_COMPANY_ID } }, employee: null },
          orderBy: { name: "asc" },
          select: { id: true, name: true, email: true },
        })
      : [],
  ]);
  const active = employees.filter((e) => e.active);
  const held = sumAmounts(active.map((e) => e.advance).filter((a) => Number(a) > 0));
  const owed = sumAmounts(active.map((e) => e.advance).filter((a) => Number(a) < 0));

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Employees</h1>
        <p className="mt-1 text-sm text-slate-600">
          Staff who hold petty cash, take advances or spend their own money on company work. Their approved expense
          claims settle what they hold (1230 Staff advances).
        </p>
      </header>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs uppercase tracking-wide text-slate-500">Held by staff</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">{formatTaka(held)}</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs uppercase tracking-wide text-slate-500">Owed to staff</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">{formatTaka(owed.replace("-", ""))}</p>
        </div>
      </div>

      {employees.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">No employees yet.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2">Name</th>
                <th className="px-4 py-2">Phone</th>
                <th className="px-4 py-2">Login</th>
                <th className="px-4 py-2 text-right">Advance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {employees.map((e) => (
                <tr key={e.id} className={e.active ? "" : "text-slate-400"}>
                  <td className="px-4 py-2">
                    <Link href={`/employees/${e.id}`} className="font-medium text-brand-700 hover:underline">
                      {e.name}
                    </Link>
                    {!e.active && <span className="ml-2 text-xs">inactive</span>}
                  </td>
                  <td className="px-4 py-2 tabular-nums">{e.phone}</td>
                  <td className="px-4 py-2">{e.user?.email ?? <span className="text-slate-400">—</span>}</td>
                  <td className="px-4 py-2 text-right tabular-nums"><AdvanceText value={e.advance} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editable && <AddEmployeeForm logins={logins.map((l) => ({ id: l.id, label: `${l.name} (${l.email})` }))} />}
    </div>
  );
}
