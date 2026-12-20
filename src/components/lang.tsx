"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useMemo, useTransition } from "react";
import { LANG_COOKIE, translator, type Lang, type Translate } from "@/lib/i18n";

const LangContext = createContext<{ lang: Lang; t: Translate }>({ lang: "en", t: translator("en") });

export function LangProvider({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  const value = useMemo(() => ({ lang, t: translator(lang) }), [lang]);
  return <LangContext value={value}>{children}</LangContext>;
}

export const useT = () => useContext(LangContext);

/** The English / Bangla switch. The choice is kept on this browser for a year. */
export function LangToggle({ dark = false }: { dark?: boolean }) {
  const { lang, t } = useT();
  const router = useRouter();
  const [pending, start] = useTransition();

  function choose(next: Lang) {
    if (next === lang) return;
    document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    start(() => router.refresh());
  }

  return (
    <div
      role="group"
      aria-label={t("Language")}
      className={`flex shrink-0 rounded-full p-0.5 text-xs font-semibold ${dark ? "bg-black/35 ring-1 ring-white/30" : "bg-brand-50 ring-1 ring-brand-100"} ${pending ? "opacity-60" : ""}`}
    >
      {(["en", "bn"] as const).map((code) => (
        <button
          key={code}
          type="button"
          lang={code}
          aria-pressed={lang === code}
          onClick={() => choose(code)}
          className={`rounded-full px-3 py-1.5 transition-colors ${
            lang === code ? "bg-brand-600 text-white" : dark ? "text-white/85 hover:text-white" : "text-brand-700 hover:text-brand-900"
          }`}
        >
          {code === "en" ? "EN" : "বাংলা"}
        </button>
      ))}
    </div>
  );
}
