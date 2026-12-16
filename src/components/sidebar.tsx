"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { BrandSwoosh } from "@/components/brand-swoosh";
import { CompanyLogo } from "@/components/company-logo";
import { authClient } from "@/lib/auth-client";
import { isActive, navSectionsFor } from "@/lib/navigation";
import type { RoleName } from "@/lib/permissions";

/** Up to two initials, for the person's badge. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter((p) => /^[\p{L}]/u.test(p) && !/^(md|mr|mrs|ms|dr)\.?$/i.test(p));
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? "?").slice(0, 2)).toUpperCase();
}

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
    <aside className="sticky top-0 hidden h-screen w-68 shrink-0 flex-col border-r border-slate-200 bg-white md:flex print:hidden">
      <Link href="/" className="flex items-center gap-3 px-5 pt-5 pb-4">
        <CompanyLogo size={48} className="ring-1 ring-slate-200" />
        <span className="leading-tight">
          <span className="block font-display text-[15px] font-bold text-brand-800">Exclusive Solutions</span>
          <span className="block text-xs font-medium text-green-700">Accounts ERP</span>
        </span>
      </Link>

      <nav aria-label="Main" className="flex-1 overflow-y-auto px-3 pb-4">
        {navSectionsFor(roles).map((section) => (
          <div key={section.group ?? "top"} className="mt-5 first:mt-1">
            {section.group && <p className="px-3 pb-1 text-xs font-medium text-slate-400">{section.group}</p>}
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const active = isActive(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={
                        active
                          ? "relative block rounded-lg bg-brand-50 px-3 py-1.5 text-sm font-semibold text-brand-700 before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-green-600"
                          : "block rounded-lg px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50 hover:text-brand-700"
                      }
                    >
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="relative overflow-hidden border-t border-slate-200">
        <BrandSwoosh className="pointer-events-none absolute inset-x-0 bottom-0 h-12 w-full" />
        <div className="relative flex items-center gap-3 px-5 pt-4 pb-14">
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-600 text-xs font-semibold text-white">
            {initials(userName)}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-brand-800">{userName}</p>
            <p className="truncate text-xs text-slate-500">{roleLabel}</p>
          </div>
          <button
            type="button"
            onClick={signOut}
            disabled={signingOut}
            className="ml-auto shrink-0 rounded-md px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-brand-700 disabled:opacity-60"
          >
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </div>
    </aside>
  );
}
