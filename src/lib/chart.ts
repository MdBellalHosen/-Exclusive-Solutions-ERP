/** Colours and number helpers for the charts. The colours themselves, for light and dark mode, are in globals.css. */
import type { Translate } from "./i18n.ts";
import { formatTaka } from "./money.ts";

/** One colour per measure, the same on every page. */
export const SERIES = { revenue: "var(--chart-revenue)", costs: "var(--chart-costs)", profit: "var(--chart-profit)", balance: "var(--chart-revenue)" } as const;
/** For parts of a whole, used in this order; a seventh part is folded into Other. */
export const PARTS = ["var(--part-1)", "var(--part-2)", "var(--part-3)", "var(--part-4)", "var(--part-5)", "var(--part-6)"] as const;
export const OTHER_COLOR = "var(--part-other)";

/** Round axis values that cover the data and zero. */
export function axisTicks(min: number, max: number, count = 4): number[] {
  const low = Math.min(0, min);
  const high = Math.max(0, max);
  if (low === high) return [0, 1];
  const rough = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= rough * 0.999) ?? 10 * power;
  const ticks: number[] = [];
  for (let i = Math.floor(low / step + 1e-9); i <= Math.ceil(high / step - 1e-9); i++) ticks.push(i * step);
  return ticks;
}

/** A short amount for axes and small spaces: ৳12.5 lakh, ৳1.2 cr, ৳40 k. */
export function shortTaka(value: number, t: Translate): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  const short = (n: number) => String(Number(n.toFixed(n < 10 ? 2 : 1)));
  if (abs >= 1e7) return `${sign}৳${short(abs / 1e7)} ${t("cr")}`;
  if (abs >= 1e5) return `${sign}৳${short(abs / 1e5)} ${t("lakh")}`;
  if (abs >= 1e3) return `${sign}৳${short(abs / 1e3)} ${t("k")}`;
  return `${sign}৳${short(abs)}`;
}

export const wholeTaka = (value: number | string) => formatTaka(value, { decimals: 0 });

export type Part = { name: string; value: number; color: string };

/** The largest parts with their colours; the rest together as Other. Zero and negative parts are left out. */
export function topParts(items: { name: string; value: number }[], other: string): Part[] {
  const sorted = items.filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  const keep = sorted.length > PARTS.length ? PARTS.length - 1 : sorted.length;
  const parts: Part[] = sorted.slice(0, keep).map((p, i) => ({ ...p, color: PARTS[i] }));
  const rest = sorted.slice(keep).reduce((sum, p) => sum + p.value, 0);
  if (rest > 0) parts.push({ name: other, value: rest, color: OTHER_COLOR });
  return parts;
}
