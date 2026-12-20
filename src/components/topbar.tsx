"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { LangToggle, useT } from "@/components/lang";
import { NavIcon } from "@/components/nav-icon";
import { ThemeToggle } from "@/components/theme-toggle";
import { BN } from "@/lib/i18n";
import { isActive, navItemsFor } from "@/lib/navigation";
import type { RoleName } from "@/lib/permissions";

/** The bar above every page on wide screens: where you are, a page finder (Ctrl K), dark mode and the language. */
export function Topbar({ roles, dark }: { roles: RoleName[]; dark: boolean }) {
  const { t } = useT();
  const pathname = usePathname();
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const items = navItemsFor(roles).filter((item) => item.available);
  const here = items.filter((item) => isActive(pathname, item.href)).sort((a, b) => b.href.length - a.href.length)[0];
  const wanted = query.trim().toLowerCase();
  const found = items.filter((item) => `${item.label} ${BN[item.label] ?? ""}`.toLowerCase().includes(wanted));

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (!dialog.current?.open) dialog.current?.showModal();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function go(href: string) {
    dialog.current?.close();
    router.push(href);
  }

  return (
    <header className="sticky top-0 z-30 hidden h-16 items-center justify-between gap-4 border-b border-slate-200/80 bg-canvas/85 px-8 backdrop-blur-md md:flex print:hidden">
      <p className="flex items-center gap-2.5 text-sm font-semibold text-brand-800">
        {here && <NavIcon href={here.href} className="size-4.5 text-brand-500" />}
        {here ? t(here.label) : ""}
      </p>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => dialog.current?.showModal()}
          className="flex w-64 items-center gap-2.5 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm text-slate-600 transition hover:border-brand-200"
        >
          <Search aria-hidden="true" className="size-4" />
          {t("Find a page")}
          <kbd className="ml-auto rounded-md bg-slate-100 px-1.5 py-0.5 font-sans text-xs">Ctrl K</kbd>
        </button>
        <ThemeToggle dark={dark} />
        <LangToggle />
      </div>
      <dialog
        ref={dialog}
        aria-label={t("Find a page")}
        onClose={() => setQuery("")}
        onClick={(event) => event.target === dialog.current && dialog.current.close()}
        className="mx-auto mt-[12vh] w-full max-w-lg rounded-2xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-brand-900/45"
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (found[0]) go(found[0].href);
          }}
          className="p-3"
        >
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("Find a page")}
            aria-label={t("Find a page")}
            className="block w-full rounded-xl border border-slate-300 px-4 py-2.5 text-sm"
          />
          <ul className="sidebar-scroll mt-2 max-h-[50vh] overflow-y-auto">
            {found.map((item) => (
              <li key={item.href}>
                <button type="button" onClick={() => go(item.href)} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-brand-50">
                  <NavIcon href={item.href} className="size-4.5 text-brand-500" />
                  {t(item.label)}
                </button>
              </li>
            ))}
            {found.length === 0 && <li className="px-3 py-4 text-sm text-slate-600">{t("No page matches that.")}</li>}
          </ul>
        </form>
      </dialog>
    </header>
  );
}
