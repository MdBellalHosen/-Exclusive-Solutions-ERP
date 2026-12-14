/** Aging buckets for receivables (PRD AR-8): days since the invoice date. */
import { fromPaisa, toPaisa, type AmountInput } from "./money.ts";

export const AGING_BUCKETS = [
  { key: "d0_30", label: "0–30 days", max: 30 },
  { key: "d31_60", label: "31–60 days", max: 60 },
  { key: "d61_90", label: "61–90 days", max: 90 },
  { key: "d90_plus", label: "Over 90 days", max: Infinity },
] as const;

export type AgingKey = (typeof AGING_BUCKETS)[number]["key"];
export type AgingTotals = Record<AgingKey, string> & { total: string };

/** Whole days from one ISO date to another; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function agingBucket(invoiceDate: string, asOf: string): AgingKey {
  const days = Math.max(0, daysBetween(invoiceDate, asOf));
  for (const bucket of AGING_BUCKETS) if (days <= bucket.max) return bucket.key;
  return "d90_plus";
}

/** Adds open amounts into buckets. */
export function ageAmounts(items: readonly { date: string; amount: AmountInput }[], asOf: string): AgingTotals {
  const sums: Record<AgingKey, bigint> = { d0_30: 0n, d31_60: 0n, d61_90: 0n, d90_plus: 0n };
  let total = 0n;
  for (const item of items) {
    const amount = toPaisa(item.amount);
    sums[agingBucket(item.date, asOf)] += amount;
    total += amount;
  }
  return {
    d0_30: fromPaisa(sums.d0_30),
    d31_60: fromPaisa(sums.d31_60),
    d61_90: fromPaisa(sums.d61_90),
    d90_plus: fromPaisa(sums.d90_plus),
    total: fromPaisa(total),
  };
}
