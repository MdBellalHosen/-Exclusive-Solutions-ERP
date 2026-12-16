"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { LogOut } from "lucide-react";
import { CompanyLogo } from "@/components/company-logo";
import { NavIcon } from "@/components/nav-icon";
import { authClient } from "@/lib/auth-client";
import { isActive, navSectionsFor } from "@/lib/navigation";
import type { RoleName } from "@/lib/permissions";

/** Up to two initials, for the person's badge. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter((p) => /^[\p{L}]/u.test(p) && !/^(md|mr|mrs|ms|dr)\.?$/i.test(p));
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? "?").slice(0, 2)).toUpperCase();
}

/**
 * The sidebar in the navy of the logo's ring, lit by the sun at the top. The page you are on
 * shows a leaf-green bar and a sun-coloured icon.
 */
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
    <aside className="brand-panel sticky top-0 hidden h-screen w-68 shrink-0 flex-col text-white md:flex print:hidden">
      <Link href="/" className="relative flex items-center gap-3 px-5 pt-6 pb-5">
        <CompanyLogo size={46} className="shadow-lg shadow-black/30 ring-2 ring-white/20" />
        <span className="leading-tight">
          <span className="block font-display text-[15px] font-bold tracking-tight text-white">Exclusive Solutions</span>
          <span className="mt-0.5 flex items-center gap-1.5 text-xs font-medium text-green-300">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-amber-400 shadow-[0_0_8px] shadow-amber-400" />
            Accounts ERP
          </span>
        </span>
      </Link>

      <div aria-hidden="true" className="mx-5 h-px bg-gradient-to-r from-green-500/60 via-white/15 to-transparent" />

      <nav aria-label="Main" className="sidebar-scroll relative flex-1 overflow-y-auto px-3 pt-3 pb-4">
        {navSectionsFor(roles).map((section) => (
          <div key={section.group ?? "top"} className="mt-5 first:mt-1">
            {section.group && (
              <p className="px-3 pb-1.5 text-[11px] font-semibold tracking-wide text-brand-300/80">{section.group}</p>
            )}
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const active = isActive(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      className={`group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
                        active
                          ? "bg-white/12 font-semibold text-white shadow-inner shadow-white/5 before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-green-400"
                          : "text-brand-100/80 hover:bg-white/6 hover:text-white"
                      }`}
                    >
                      <NavIcon
                        href={item.href}
                        className={`size-4.5 shrink-0 transition-colors ${active ? "text-amber-400" : "text-brand-300 group-hover:text-brand-100"}`}
                      />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="relative border-t border-white/10 bg-black/10 px-4 py-4">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="grid size-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-green-500 to-green-700 text-xs font-semibold text-white ring-2 ring-white/15"
          >
            {initials(userName)}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{userName}</p>
            <p className="truncate text-xs text-brand-200/80">{roleLabel}</p>
          </div>
          <button
            type="button"
            onClick={signOut}
            disabled={signingOut}
            title="Sign out"
            className="ml-auto grid size-9 shrink-0 place-items-center rounded-lg text-brand-200 hover:bg-white/10 hover:text-white disabled:opacity-60"
          >
            <LogOut aria-hidden="true" className="size-4" />
            <span className="sr-only">{signingOut ? "Signing out…" : "Sign out"}</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
