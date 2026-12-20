"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { LogOut, Menu, Plus } from "lucide-react";
import { useT } from "@/components/lang";
import { NavIcon } from "@/components/nav-icon";
import { initials } from "@/components/sidebar";
import { authClient } from "@/lib/auth-client";
import { isActive, navSectionsFor } from "@/lib/navigation";
import { can, type RoleName } from "@/lib/permissions";

/** The menu on phones, where the sidebar is hidden; field staff submit expenses from here. */
export function MobileNav({ roles, userName, roleLabel }: { roles: RoleName[]; userName: string; roleLabel: string }) {
  const { t } = useT();
  const pathname = usePathname();
  const router = useRouter();
  const menu = useRef<HTMLDetailsElement>(null);
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    await authClient.signOut();
    router.push("/login");
    router.refresh();
  }
  useEffect(() => {
    if (menu.current) menu.current.open = false;
  }, [pathname]);

  return (
    <div className="flex items-center gap-2">
      {can(roles, "expenses.submit") && (
        <Link href="/expenses/new" className="flex items-center gap-1 rounded-lg bg-green-700 px-3 py-1.5 text-sm font-medium text-white shadow-sm">
          <Plus aria-hidden="true" className="size-4" />
          {t("Expense")}
        </Link>
      )}
      <details ref={menu} className="relative">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white">
          <Menu aria-hidden="true" className="size-4" />
          {t("Menu")}
        </summary>
        <nav
          aria-label="Main"
          className="absolute right-0 z-40 mt-2 max-h-[75vh] w-68 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl shadow-brand-900/20"
        >
          {navSectionsFor(roles).map((section) => (
            <div key={section.group ?? "top"} className="mt-3 first:mt-0">
              {section.group && <p className="px-3 pb-1 text-[11px] font-semibold tracking-wide text-slate-500">{t(section.group)}</p>}
              {section.items.map((item) => {
                const active = isActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm ${active ? "bg-brand-50 font-semibold text-brand-700" : "text-slate-700"}`}
                  >
                    <NavIcon href={item.href} className={`size-4.5 shrink-0 ${active ? "text-amber-500" : "text-brand-400"}`} />
                    {t(item.label)}
                  </Link>
                );
              })}
            </div>
          ))}
          <div className="mt-3 flex items-center gap-3 border-t border-slate-100 px-3 pt-3 pb-1">
            <span
              aria-hidden="true"
              className="grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-green-500 to-green-700 text-xs font-semibold text-white"
            >
              {initials(userName)}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-800">{userName}</p>
              <p className="truncate text-xs text-slate-500">{roleLabel}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={signOut}
            disabled={signingOut}
            className="mt-1 flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-60"
          >
            <LogOut aria-hidden="true" className="size-4.5 shrink-0" />
            {signingOut ? t("Signing out…") : t("Sign out")}
          </button>
        </nav>
      </details>
    </div>
  );
}
