/** Stock quantities and labels. Pure helpers; quantities are whole thousandths (bigint), like paisa for money. */
import { toScaled } from "./invoice-math.ts";

/** Matches the StockCategory enum in prisma/schema.prisma. */
export const STOCK_CATEGORIES = ["PANEL", "INVERTER", "BATTERY", "STRUCTURE", "CABLE", "ACCESSORY", "OTHER"] as const;
export type StockCategoryName = (typeof STOCK_CATEGORIES)[number];

export const STOCK_CATEGORY_LABELS: Record<StockCategoryName, string> = {
  PANEL: "Solar panels",
  INVERTER: "Inverters",
  BATTERY: "Batteries",
  STRUCTURE: "Mounting structure",
  CABLE: "Cables",
  ACCESSORY: "Accessories",
  OTHER: "Other",
};

export const MOVEMENT_LABELS: Record<"IN" | "OUT" | "COUNT", string> = { IN: "Stock in", OUT: "Stock out", COUNT: "Stock count" };

const MAX_QUANTITY = 99_999_999_999n;

/** "12.5" → 12500n. Throws a RangeError or TypeError for anything that is not a sensible quantity. */
export function toQuantity(value: string): bigint {
  const thousandths = toScaled(value.trim().replace(/,/g, ""), 3, "Quantity");
  if (thousandths < 0n) throw new RangeError("A quantity cannot be negative.");
  if (thousandths > MAX_QUANTITY) throw new RangeError("That quantity is too large.");
  return thousandths;
}

/** 12500n → "12.5"; the plain number for the database and for screens. */
export function fromQuantity(thousandths: bigint): string {
  const negative = thousandths < 0n;
  const abs = negative ? -thousandths : thousandths;
  const fraction = (abs % 1000n).toString().padStart(3, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${abs / 1000n}${fraction ? `.${fraction}` : ""}`;
}

/** A signed quantity as Prisma returns it, e.g. "-12.500", in thousandths. */
export function parseStored(value: { toString(): string } | null | undefined): bigint {
  const [, sign, whole, fraction = ""] = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value?.toString() ?? "0") ?? ["", "", "0", ""];
  const abs = BigInt(whole) * 1000n + BigInt(fraction.padEnd(3, "0").slice(0, 3));
  return sign ? -abs : abs;
}

/** Quantity × unit price, in paisa, rounded to the nearest paisa. */
export function stockValue(thousandths: bigint, unitPaisa: bigint): bigint {
  const product = thousandths * unitPaisa;
  return product >= 0n ? (product + 500n) / 1000n : -((-product + 500n) / 1000n);
}

export type StockLevel = "out" | "low" | "ok";

/** Out when nothing is left; low at or under the reorder level, when one is set. */
export function stockLevel(onHand: bigint, reorder: bigint): StockLevel {
  if (onHand <= 0n) return "out";
  return reorder > 0n && onHand <= reorder ? "low" : "ok";
}
