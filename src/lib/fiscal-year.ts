/**
 * Fiscal year helpers. Bangladesh's fiscal year runs from 1 July to 30 June.
 *
 * Business dates are plain ISO strings ("2026-12-14") so a server running in
 * UTC never shifts a Dhaka date to the day before.
 */

export const BANGLADESH_FY_START_MONTH = 7;
export const BUSINESS_TIME_ZONE = "Asia/Dhaka";

export type FiscalYear = {
  /** Calendar year the fiscal year starts in, e.g. 2026. */
  startYear: number;
  /** "2026-27" */
  label: string;
  /** "2627", used in voucher numbers. */
  code: string;
  /** "2026-07-01" */
  startDate: string;
  /** "2027-06-30" */
  endDate: string;
};

export type FiscalPeriod = {
  /** 1 for the first month of the fiscal year. */
  index: number;
  /** "Jul 2026" */
  label: string;
  startDate: string;
  endDate: string;
};

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function isoDate(year: number, month: number, day: number): string {
  return `${year}-${pad(month)}-${pad(day)}`;
}

function parseIsoDate(date: string): { year: number; month: number; day: number } {
  const match = ISO_DATE.exec(date);
  if (!match) throw new TypeError(`Expected a date like 2026-12-14, got "${date}"`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new RangeError(`Not a real date: "${date}"`);
  }
  return { year, month, day };
}

/** Today's (or the given instant's) calendar date in Dhaka, as "YYYY-MM-DD". */
export function toBusinessDate(instant: Date = new Date(), timeZone = BUSINESS_TIME_ZONE): string {
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

/** The fiscal year that contains `date`. */
export function fiscalYearFor(date: string, startMonth = BANGLADESH_FY_START_MONTH): FiscalYear {
  if (!Number.isInteger(startMonth) || startMonth < 1 || startMonth > 12) {
    throw new RangeError(`Start month must be 1–12, got ${startMonth}`);
  }
  const { year, month } = parseIsoDate(date);
  const startYear = month >= startMonth ? year : year - 1;

  if (startMonth === 1) {
    return {
      startYear,
      label: String(startYear),
      code: String(startYear),
      startDate: isoDate(startYear, 1, 1),
      endDate: isoDate(startYear, 12, 31),
    };
  }

  const endYear = startYear + 1;
  const endMonth = startMonth - 1;
  const shortStart = String(startYear).slice(-2);
  const shortEnd = String(endYear).slice(-2);
  return {
    startYear,
    label: `${startYear}-${shortEnd}`,
    code: `${shortStart}${shortEnd}`,
    startDate: isoDate(startYear, startMonth, 1),
    endDate: isoDate(endYear, endMonth, daysInMonth(endYear, endMonth)),
  };
}

/** The twelve monthly periods of a fiscal year, in order. */
export function fiscalPeriods(fiscalYear: FiscalYear): FiscalPeriod[] {
  const { year: firstYear, month: firstMonth } = parseIsoDate(fiscalYear.startDate);
  return Array.from({ length: 12 }, (_, i) => {
    const offset = firstMonth - 1 + i;
    const year = firstYear + Math.floor(offset / 12);
    const month = (offset % 12) + 1;
    return {
      index: i + 1,
      label: `${MONTHS.at(month - 1)} ${year}`,
      startDate: isoDate(year, month, 1),
      endDate: isoDate(year, month, daysInMonth(year, month)),
    };
  });
}
