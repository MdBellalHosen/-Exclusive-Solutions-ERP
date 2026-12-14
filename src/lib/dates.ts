/**
 * Business dates are stored in DATE columns. Prisma reads and writes them as
 * JavaScript Dates at midnight UTC, so convert at that boundary only.
 */

/** "2026-12-14" → Date at 2026-12-14T00:00:00Z, for DATE columns. */
export function toDbDate(isoDate: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    throw new TypeError(`Expected a date like 2026-12-14, got "${isoDate}"`);
  }
  return new Date(`${isoDate}T00:00:00.000Z`);
}

/** A DATE column value from Prisma → "2026-12-14". */
export function fromDbDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** "2026-12-14" → "14/12/2026", the format used on screens and printouts. */
export function formatDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-");
  return `${day}/${month}/${year}`;
}
