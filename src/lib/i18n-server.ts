import { cookies } from "next/headers";
import { cache } from "react";
import { LANG_COOKIE, toLang, translator } from "./i18n";

/** Whether dark mode was chosen on this browser. */
export const isDark = async () => (await cookies()).get("theme")?.value === "dark";

/** The language chosen on this browser, and its translator, for server components. */
export const getT = cache(async () => {
  const lang = toLang((await cookies()).get(LANG_COOKIE)?.value);
  return { lang, t: translator(lang) };
});
