/**
 * Landed cost of an import (PRD AP-5): the equipment's value in Taka plus the freight, duty,
 * C&F and bank charges paid to bring it in, spread over the import bill's lines by value.
 * Import VAT, advance tax (AT) and advance income tax (AIT) are claimable taxes, not cost.
 */
import { divRound } from "./invoice-math.ts";
import { fromPaisa, toPaisa, type AmountInput } from "./money.ts";

export const LANDED_COST_TYPES = [
  "FREIGHT",
  "INSURANCE",
  "CUSTOMS_DUTY",
  "REGULATORY_DUTY",
  "SUPPLEMENTARY_DUTY",
  "IMPORT_VAT",
  "ADVANCE_TAX",
  "ADVANCE_INCOME_TAX",
  "CF_AGENT",
  "PORT_CHARGES",
  "BANK_CHARGES",
  "OTHER",
] as const;
export type LandedCostType = (typeof LANDED_COST_TYPES)[number];

/** Taxes paid at import that are claimed back, with the account each goes to. */
export const IMPORT_TAX_ACCOUNTS: Partial<Record<LandedCostType, string>> = {
  IMPORT_VAT: "1410",
  ADVANCE_TAX: "1410",
  ADVANCE_INCOME_TAX: "1440",
};

export function isImportTax(type: string | null | undefined): boolean {
  return Boolean(type && type in IMPORT_TAX_ACCOUNTS);
}

/**
 * Spreads a cost over lines in proportion to their value. The last line with any value takes
 * the rounding difference, so the shares add up to the cost exactly.
 */
export function spreadByValue(cost: AmountInput, values: readonly AmountInput[]): string[] {
  const total = toPaisa(cost);
  const weights = values.map((value) => toPaisa(value));
  const sum = weights.reduce((acc, w) => acc + w, 0n);
  if (sum <= 0n) return weights.map(() => "0.00");
  const shares = weights.map((w) => divRound(total * w, sum));
  const last = weights.map((w) => w > 0n).lastIndexOf(true);
  const others = shares.reduce((acc, share, i) => (i === last ? acc : acc + share), 0n);
  shares[last] = total - others;
  return shares.map(fromPaisa);
}

/** Landed cost per unit: (value + share of costs) ÷ quantity, rounded to the paisa. */
export function perUnit(value: AmountInput, share: AmountInput, quantity: AmountInput): string {
  const qty = Number(String(quantity));
  if (!(qty > 0)) return "0.00";
  // Quantities have up to 3 decimals: scale to thousandths to stay in integers.
  const thousandths = BigInt(Math.round(qty * 1000));
  return fromPaisa(divRound((toPaisa(value) + toPaisa(share)) * 1000n, thousandths));
}
