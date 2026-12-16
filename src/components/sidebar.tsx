"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { CompanyLogo } from "@/components/company-logo";
import { authClient } from "@/lib/auth-client";
import { isActive, navItemsFor } from "@/lib/navigation";
import type { RoleName } from "@/lib/permissions";

export function Sidebar({
  userName,
  roleLabel,
  roles,
}: {
  userName: string;
  roleLabel: string;
  roles: RoleName[];
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    await authClient.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white md:flex print:hidden">
      <Link href="/" className="flex items-center gap-3 border-b border-slate-200 px-5 py-4">
        <CompanyLogo size={44} className="ring-1 ring-slate-200" />
        <span>
          <span className="block text-sm font-semibold text-slate-900">Exclusive Solutions</span>
          <span className="block text-xs text-slate-500">ERP · Accounts</span>
        </span>
      </Link>

      <nav aria-label="Main" className="flex-1 space-y-1 p-3">
        {navItemsFor(roles).map((item) => {
          if (!item.available) {
            return (
              <span
                key={item.href}
                aria-disabled="true"
                title={`Planned: ${item.stage}`}
                className="flex items-center justify-between rounded-md px-3 py-2 text-sm text-slate-400"
              >
                {item.label}
                <span className="text-[11px]">{item.stage}</span>
              </span>
            );
          }

          const active = isActive(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={
                active
                  ? "block rounded-md bg-brand-50 px-3 py-2 text-sm font-medium text-brand-700"
                  : "block rounded-md px-3 py-2 text-sm text-slate-700 hover:bg-slate-100"
              }
            >
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 px-5 py-4">
        <p className="truncate text-sm font-medium text-slate-900">{userName}</p>
        <p className="truncate text-xs text-slate-500">{roleLabel}</p>
        <button
          type="button"
          onClick={signOut}
          disabled={signingOut}
          className="mt-3 text-sm text-slate-600 underline hover:text-slate-900 disabled:opacity-60"
        >
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
      </div>
    </aside>
  );
}
