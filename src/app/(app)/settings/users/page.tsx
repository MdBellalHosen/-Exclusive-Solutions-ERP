import type { Metadata } from "next";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { ROLE_LABELS, requiresTwoFactor } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";
import { listUsers } from "@/modules/users/service";
import { AddUserForm, UserControls } from "./user-forms";

export const metadata: Metadata = { title: "Users & roles" };

export default async function UsersPage() {
  const me = await requirePermission("users.manage");
  const users = await listUsers(prisma, DEFAULT_COMPANY_ID);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Users &amp; roles</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          Add the people who use the ERP and choose what each may do. New people get a temporary password,
          shown once. {requiresTwoFactor(["ADMIN"]) &&
            "Admins and Accountants must turn on two-factor authentication at their first sign-in."}
        </p>
      </header>

      <AddUserForm />

      <ul className="space-y-3">
        {users.map((user) => {
          const roles = user.roles.map((r) => r.role);
          const needs2fa = requiresTwoFactor(roles);
          return (
            <li
              key={user.id}
              className={`rounded-xl border border-slate-200 bg-white p-5 ${user.active ? "" : "opacity-60"}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium">
                    {user.name} {user.id === me.id && <span className="text-sm text-slate-500">(you)</span>}
                  </p>
                  <p className="text-sm text-slate-600">{user.email}</p>
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  {roles.map((role) => (
                    <span key={role} className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-700">
                      {ROLE_LABELS[role]}
                    </span>
                  ))}
                  <span
                    className={`rounded-full px-2 py-0.5 ${
                      user.twoFactorEnabled
                        ? "bg-green-100 text-green-800"
                        : needs2fa
                          ? "bg-amber-100 text-amber-800"
                          : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {user.twoFactorEnabled ? "2FA on" : needs2fa ? "2FA needed" : "2FA off"}
                  </span>
                  {!user.active && <span className="rounded-full bg-red-50 px-2 py-0.5 text-red-700">Inactive</span>}
                </div>
              </div>
              <div className="mt-4 border-t border-slate-100 pt-4">
                <UserControls
                  userId={user.id}
                  name={user.name}
                  roles={roles}
                  active={user.active}
                  isSelf={user.id === me.id}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
