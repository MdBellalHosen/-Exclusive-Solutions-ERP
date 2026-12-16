/**
 * Dates for recurring vouchers (PRD VCH-8) and recurring invoices (O&M and consultancy contracts).
 * Day 29–31 falls on the last day of shorter months.
 */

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

/** The day of month, `months` months after the month of `date`. */
export function monthsAhead(date: string, months: number, day: number): string {
  const m = ISO.exec(date);
  if (!m) throw new RangeError(`Not a date: ${date}`);
  const index = Number(m[1]) * 12 + (Number(m[2]) - 1) + months;
  return dayInMonth(Math.floor(index / 12), (index % 12) + 1, day);
}

/** The same day of month in the following month. */
export function nextMonth(date: string, day: number): string {
  return monthsAhead(date, 1, day);
}

const MONTH = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const monthName = (date: string) => MONTH.format(new Date(`${date.slice(0, 7)}-01T00:00:00Z`));

/** The months an invoice dated `date` covers, e.g. "December 2026" or "January 2027 to March 2027". */
export function servicePeriod(date: string, everyMonths: number): string {
  if (everyMonths <= 1) return monthName(date);
  return `${monthName(date)} to ${monthName(monthsAhead(date, everyMonths - 1, 1))}`;
}

/** Days from one date to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
