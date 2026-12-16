/** Dates for monthly recurring vouchers (PRD VCH-8). Day 29–31 falls on the last day of shorter months. */

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad = (n: number) => String(n).padStart(2, "0");

/** The given day in a month, or the month's last day when it is shorter. `month` is 1–12. */
export function dayInMonth(year: number, month: number, day: number): string {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${pad(month)}-${pad(Math.min(day, last))}`;
}

/** The first date on or after `from` that falls on the day of month. */
export function firstOnOrAfter(from: string, day: number): string {
  const m = ISO.exec(from);
  if (!m) throw new RangeError(`Not a date: ${from}`);
  const [y, mo] = [Number(m[1]), Number(m[2])];
  const same = dayInMonth(y, mo, day);
  if (same >= from) return same;
  return mo === 12 ? dayInMonth(y + 1, 1, day) : dayInMonth(y, mo + 1, day);
}

/** The same day of month in the following month. */
export function nextMonth(date: string, day: number): string {
  const m = ISO.exec(date);
  if (!m) throw new RangeError(`Not a date: ${date}`);
  const [y, mo] = [Number(m[1]), Number(m[2])];
  return mo === 12 ? dayInMonth(y + 1, 1, day) : dayInMonth(y, mo + 1, day);
}
