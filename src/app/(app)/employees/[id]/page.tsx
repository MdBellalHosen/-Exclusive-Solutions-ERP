import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { fiscalYearFor, toBusinessDate } from "@/lib/fiscal-year";
import { VOUCHER_TYPE_LABELS } from "@/lib/labels";
import { formatTaka } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { employeeStatement } from "@/modules/expenses/employees";
import { AdvanceText } from "../advance-text";
import { AdvanceForm, EditEmployeeForm } from "../employee-forms";
import { AdminDelete } from "@/components/admin-controls";

export const metadata: Metadata = { title: "Employee" };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const amount = (value: string) => (/^0(\.0+)?$/.test(value) ? "" : formatTaka(value, { symbol: false }));

export default async function EmployeePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string; to?: string }>;
}) {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { id } = await params;
  const employee = await prisma.party.findFirst({ where: { id, companyId: DEFAULT_COMPANY_ID, isEmployee: true } });
  if (!employee) notFound();
  const editable = can(user.roles, "documents.draft");

  const query = await searchParams;
  const today = toBusinessDate();
  const to = query.to && ISO.test(query.to) ? query.to : today;
  const from = query.from && ISO.test(query.from) ? query.from : fiscalYearFor(to).startDate;
  const [statement, logins, money, pendingClaims] = await Promise.all([
    employeeStatement(prisma, DEFAULT_COMPANY_ID, employee.id, from, to),
    editable
      ? prisma.user.findMany({
          where: {
            active: true,
            roles: { some: { companyId: DEFAULT_COMPANY_ID } },
            OR: employee.userId ? [{ employee: null }, { id: employee.userId }] : [{ employee: null }],
          },
          orderBy: { name: "asc" },
          select: { id: true, name: true, email: true },
        })
      : [],
    editable
      ? prisma.account.findMany({
          where: {
            companyId: DEFAULT_COMPANY_ID,
            isGroup: false,
            active: true,
            OR: [{ isCash: true }, { isBank: true }, { isMobileWallet: true }],
          },
          orderBy: { code: "asc" },
          select: { id: true, code: true, name: true },
        })
      : [],
    prisma.expenseClaim.aggregate({
      where: { companyId: DEFAULT_COMPANY_ID, employeeId: employee.id, status: { in: ["SUBMITTED", "APPROVED"] } },
      _sum: { amount: true },
      _count: true,
    }),
  ]);

  return (
    <div className="space-y-6">
      <header>
        <Link href="/employees" className="text-sm text-slate-600 underline">
          ← Employees
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">{employee.name}</h1>
        <p className="mt-1 text-sm text-slate-600">
          On {formatDate(to)}: <AdvanceText value={statement.closing} />
          {pendingClaims._count > 0 && (
            <>
              {" "}
              · {pendingClaims._count} claim{pendingClaims._count === 1 ? "" : "s"} of{" "}
              {formatTaka(pendingClaims._sum.amount?.toString() ?? "0")} waiting for approval
            </>
          )}
        </p>
      </header>

      {editable && (
        <AdvanceForm
          employeeId={employee.id}
          today={today}
          accounts={money.map((m) => ({ id: m.id, label: `${m.code} ${m.name}` }))}
        />
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-lg font-semibold">Advance account</h2>
          <form method="get" className="flex items-end gap-2">
            <label className="text-sm font-medium text-slate-700">
              From
              <input type="date" name="from" defaultValue={from} className="mt-1 block rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
            </label>
            <label className="text-sm font-medium text-slate-700">
              To
              <input type="date" name="to" defaultValue={to} className="mt-1 block rounded-lg border border-slate-300 px-2 py-1.5 text-sm" />
            </label>
            <button type="submit" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              Show
            </button>
          </form>
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 text-left text-xs">
              <tr>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Voucher</th>
                <th className="px-3 py-2">Details</th>
                <th className="px-3 py-2 text-right">Given ৳</th>
                <th className="px-3 py-2 text-right">Spent / returned ৳</th>
                <th className="px-3 py-2 text-right">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr className="text-slate-600">
                <td className="px-3 py-2 tabular-nums">{formatDate(from)}</td>
                <td className="px-3 py-2" colSpan={4}>
                  Opening balance
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  <AdvanceText value={statement.opening} />
                </td>
              </tr>
              {statement.lines.map((line, i) => (
                <tr key={`${line.voucherId}-${i}`}>
                  <td className="px-3 py-2 tabular-nums">{formatDate(line.date)}</td>
                  <td className="px-3 py-2">
                    <Link href={`/vouchers/${line.voucherId}`} className="text-brand-700 hover:underline">
                      {line.number}
                    </Link>{" "}
                    <span className="text-xs text-slate-500">{VOUCHER_TYPE_LABELS[line.type]}</span>
                  </td>
                  <td className="px-3 py-2 text-slate-600">{line.narration}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{amount(line.debit)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{amount(line.credit)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    <AdvanceText value={line.balance} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {editable && (
        <EditEmployeeForm
          employee={{ id: employee.id, name: employee.name, phone: employee.phone, userId: employee.userId, active: employee.active }}
          logins={logins.map((l) => ({ id: l.id, label: `${l.name} (${l.email})` }))}
        />
      )}
      {user.roles.includes("ADMIN") && <AdminDelete kind="employee" id={employee.id} name={employee.name} />}
    </div>
  );
}
