/** Short dates for chart axes, in the chosen language with ordinary digits. */
import { toDbDate } from "./dates.ts";
import type { Lang } from "./i18n.ts";

const locale = (lang: Lang) => (lang === "bn" ? "bn-BD-u-nu-latn" : "en-GB");

/** "2026-12-20" → "20 Dec", or "Dec 26" for a month. */
export function shortDate(date: string, bucket: "day" | "week" | "month", lang: Lang): string {
  const options: Intl.DateTimeFormatOptions = bucket === "month" ? { month: "short", year: "2-digit" } : { day: "numeric", month: "short" };
  return new Intl.DateTimeFormat(locale(lang), { ...options, timeZone: "UTC" }).format(toDbDate(date));
}

/** "2026-12-01" → "December 2026". */
export function monthName(date: string, lang: Lang): string {
  return new Intl.DateTimeFormat(locale(lang), { month: "long", year: "numeric", timeZone: "UTC" }).format(toDbDate(date));
}
