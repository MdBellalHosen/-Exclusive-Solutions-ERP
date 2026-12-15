import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { can, projectAccess } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";
import { employeeForUser } from "@/modules/expenses/employees";
import { ClaimForm } from "./claim-form";

export const metadata: Metadata = { title: "New expense" };

export default async function NewExpensePage() {
  const user = await requirePermission("expenses.submit");
  const accountsTeam = can(user.roles, "documents.draft");
  const access = projectAccess(user.roles);
  const [accounts, projects, ownEmployee, employees, moneyAccounts] = await Promise.all([
    prisma.account.findMany({
      where: { companyId: DEFAULT_COMPANY_ID, type: "EXPENSE", isGroup: false, active: true },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true },
    }),
    access === "none"
      ? []
      : prisma.project.findMany({
          where: {
            companyId: DEFAULT_COMPANY_ID,
            status: { notIn: ["CLOSED", "CANCELLED"] },
            ...(access === "own" ? { managerId: user.id } : {}),
          },
          orderBy: { code: "asc" },
          select: { id: true, code: true, name: true },
        }),
    employeeForUser(prisma, DEFAULT_COMPANY_ID, user.id),
    accountsTeam
      ? prisma.party.findMany({
          where: { companyId: DEFAULT_COMPANY_ID, isEmployee: true, active: true },
          orderBy: { name: "asc" },
          select: { id: true, name: true },
        })
      : [],
    accountsTeam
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
  ]);

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <header>
        <Link href="/expenses" className="text-sm text-slate-600 underline">
          ← Expenses
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">New expense</h1>
        <p className="mt-1 text-sm text-slate-600">
          Enter it on the day you spend it and take a photo of the receipt or memo.
        </p>
      </header>
      {!accountsTeam && !ownEmployee ? (
        <p className="rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Your login is not linked to an employee record yet, so expenses cannot be put against your name. Ask the
          accountant to link it on the Employees page.
        </p>
      ) : (
        <ClaimForm
          today={toBusinessDate()}
          accounts={accounts.map((a) => ({ id: a.id, label: `${a.name} (${a.code})` }))}
          projects={projects.map((p) => ({ id: p.id, label: `${p.code} · ${p.name}` }))}
          employees={employees.map((e) => ({ id: e.id, label: e.name }))}
          moneyAccounts={moneyAccounts.map((m) => ({ id: m.id, label: `${m.code} ${m.name}` }))}
          ownEmployeeId={ownEmployee?.id ?? null}
          projectRequired={access === "own"}
        />
      )}
    </div>
  );
}
