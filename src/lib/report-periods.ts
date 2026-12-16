/** Date ranges for reports: the period to compare with, and changes between two amounts. */
import { fromPaisa, toPaisa, type AmountInput } from "./money.ts";

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

function parts(date: string) {
  const match = ISO.exec(date);
  if (!match) throw new RangeError(`Not a date: ${date}`);
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const utc = (date: string) => {
  const { y, m, d } = parts(date);
  return Date.UTC(y, m - 1, d);
};
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export function addDays(date: string, days: number): string {
  return iso(utc(date) + days * 86_400_000);
}

/**
 * The period just before [from, to]. Whole calendar months compare with the same number of
 * whole months before them (December with November, a quarter with the quarter before);
 * any other range with the same number of days ending the day before `from`.
 */
export function previousPeriod(from: string, to: string): { from: string; to: string } {
  const a = parts(from);
  const b = parts(to);
  if (a.d === 1 && b.d === lastDay(b.y, b.m)) {
    const months = (b.y - a.y) * 12 + (b.m - a.m) + 1;
    const start = new Date(Date.UTC(a.y, a.m - 1 - months, 1));
    const end = new Date(Date.UTC(a.y, a.m - 1, 0));
    return { from: iso(start.getTime()), to: iso(end.getTime()) };
  }
  const days = Math.round((utc(to) - utc(from)) / 86_400_000) + 1;
  return { from: addDays(from, -days), to: addDays(from, -1) };
}

/** The change from `before` to `now`, and as a percentage of `before` (null when it was zero). */
export function change(now: AmountInput, before: AmountInput): { amount: string; percent: string | null } {
  const a = toPaisa(now);
  const b = toPaisa(before);
  const diff = a - b;
  if (b === 0n) return { amount: fromPaisa(diff), percent: null };
  const base = b < 0n ? -b : b;
  const neg = diff < 0n;
  const abs = neg ? -diff : diff;
  const tenths = (abs * 1000n + base / 2n) / base;
  return { amount: fromPaisa(diff), percent: `${neg && tenths > 0n ? "-" : ""}${tenths / 10n}.${tenths % 10n}` };
}
