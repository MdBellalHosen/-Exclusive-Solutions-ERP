"use client";

import { useState } from "react";
import { Moon, Sun } from "lucide-react";
import { useT } from "@/components/lang";

/** The light / dark switch. The choice is kept on this browser for a year; light until it is pressed. */
export function ThemeToggle({ dark }: { dark: boolean }) {
  const { t } = useT();
  const [on, setOn] = useState(dark);

  function toggle() {
    const root = document.documentElement;
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    document.cookie = `theme=${next}; path=/; max-age=31536000; samesite=lax`;
    setOn(next === "dark");
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={on}
      aria-label={t("Dark mode")}
      title={t("Dark mode")}
      className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700 ring-1 ring-brand-100 transition hover:text-brand-900"
    >
      <Moon aria-hidden="true" className="size-4 dark:hidden" />
      <Sun aria-hidden="true" className="hidden size-4 dark:block" />
    </button>
  );
}
