"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { Menu, Plus } from "lucide-react";
import { NavIcon } from "@/components/nav-icon";
import { isActive, navSectionsFor } from "@/lib/navigation";
import { can, type RoleName } from "@/lib/permissions";

/** The menu on phones, where the sidebar is hidden; field staff submit expenses from here. */
export function MobileNav({ roles }: { roles: RoleName[] }) {
  const pathname = usePathname();
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (menu.current) menu.current.open = false;
  }, [pathname]);

  return (
    <div className="flex items-center gap-2">
      {can(roles, "expenses.submit") && (
        <Link href="/expenses/new" className="flex items-center gap-1 rounded-lg bg-green-600 px-3 py-1.5 text-sm font-medium text-white shadow-sm">
          <Plus aria-hidden="true" className="size-4" />
          Expense
        </Link>
      )}
      <details ref={menu} className="relative">
        <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-sm font-medium text-white ring-1 ring-white/20">
          <Menu aria-hidden="true" className="size-4" />
          Menu
        </summary>
        <nav
          aria-label="Main"
          className="absolute right-0 z-40 mt-2 max-h-[75vh] w-68 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-2xl shadow-brand-900/20"
        >
          {navSectionsFor(roles).map((section) => (
            <div key={section.group ?? "top"} className="mt-3 first:mt-0">
              {section.group && <p className="px-3 pb-1 text-[11px] font-semibold tracking-wide text-slate-400">{section.group}</p>}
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
                    {item.label}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </details>
    </div>
  );
}
