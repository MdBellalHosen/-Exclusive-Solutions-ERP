"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { LogOut } from "lucide-react";
import { CompanyLogo } from "@/components/company-logo";
import { useT } from "@/components/lang";
import { NavIcon } from "@/components/nav-icon";
import { authClient } from "@/lib/auth-client";
import { isActive, navSectionsFor } from "@/lib/navigation";
import type { RoleName } from "@/lib/permissions";

/** Up to two initials, for the person's badge. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter((p) => /^[\p{L}]/u.test(p) && !/^(md|mr|mrs|ms|dr)\.?$/i.test(p));
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? "?").slice(0, 2)).toUpperCase();
}

/** The sidebar. The page you are on is tinted, with a sun-coloured bar at its edge. */
export function Sidebar({
  userName,
  roleLabel,
  roles,
}: {
  userName: string;
  roleLabel: string;
  roles: RoleName[];
}) {
  const { t } = useT();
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
    <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-slate-200/80 bg-white md:flex print:hidden">
      <Link href="/" className="mx-3 mt-4 flex items-center gap-3 rounded-2xl border border-slate-200/80 p-3 shadow-card transition hover:border-brand-200">
        <CompanyLogo size={44} className="ring-1 ring-slate-200" />
        <span className="min-w-0 leading-tight">
          <span className="block font-display text-sm font-bold tracking-tight text-brand-800">Exclusive Solutions</span>
          <span className="mt-1 block text-xs text-slate-600">{t("Accounts, stock and projects")}</span>
        </span>
      </Link>

      <nav aria-label="Main" className="sidebar-scroll flex-1 overflow-y-auto px-3 pt-4 pb-4">
        {navSectionsFor(roles).map((section) => (
          <div key={section.group ?? "top"} className="mt-5 first:mt-0">
            {section.group && <p className="px-3 pb-1.5 text-xs font-medium text-slate-500">{t(section.group)}</p>}
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const active = isActive(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={`group relative flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors ${
                        active
                          ? "bg-brand-50 font-semibold text-brand-700 before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-amber-400"
                          : "text-slate-700 hover:bg-slate-50 hover:text-brand-800"
                      }`}
                    >
                      <NavIcon
                        href={item.href}
                        className={`size-4.5 shrink-0 transition ${active ? "text-brand-500" : "text-slate-500 group-hover:scale-110 group-hover:text-brand-500"}`}
                      />
                      {t(item.label)}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="flex items-center gap-3 border-t border-slate-200/80 px-4 py-3.5">
        <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-600 text-xs font-semibold text-white">
          {initials(userName)}
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">{userName}</p>
          <p className="truncate text-xs text-slate-600">{roleLabel}</p>
        </div>
        <button
          type="button"
          onClick={signOut}
          disabled={signingOut}
          title={t("Sign out")}
          className="ml-auto grid size-9 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700 disabled:opacity-60"
        >
          <LogOut aria-hidden="true" className="size-4" />
          <span className="sr-only">{signingOut ? t("Signing out…") : t("Sign out")}</span>
        </button>
      </div>
    </aside>
  );
}
