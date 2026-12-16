"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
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
        <Link href="/expenses/new" className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-medium text-white">
          + Expense
        </Link>
      )}
      <details ref={menu} className="relative">
        <summary className="cursor-pointer list-none rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-brand-700">
          Menu
        </summary>
        <nav
          aria-label="Main"
          className="absolute right-0 z-40 mt-2 max-h-[75vh] w-64 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-xl shadow-brand-900/10"
        >
          {navSectionsFor(roles).map((section) => (
            <div key={section.group ?? "top"} className="mt-3 first:mt-0">
              {section.group && <p className="px-3 pb-1 text-xs font-medium text-slate-400">{section.group}</p>}
              {section.items.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive(pathname, item.href) ? "page" : undefined}
                  className={`block rounded-lg px-3 py-2 text-sm ${isActive(pathname, item.href) ? "bg-brand-50 font-semibold text-brand-700" : "text-slate-700"}`}
                >
                  {item.label}
                </Link>
              ))}
            </div>
          ))}
        </nav>
      </details>
    </div>
  );
}
