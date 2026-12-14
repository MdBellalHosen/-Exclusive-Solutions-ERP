/**
 * VAT and income tax deducted when paying a supplier (PRD AP-3, AP-4, TAX-4, TAX-5).
 *
 *   VDS = amount × r / (100 + r)        the VAT inside a VAT-inclusive amount, at the supplier's VDS rate r
 *   TDS = (amount − VDS) × t / 100      income tax on the value before VAT, at the supplier's TDS rate t
 *
 * These are suggestions shown on the payment form; the accountant can change them. Confirm the
 * method for each supplier category with the VAT and tax consultant.
 */
import { divRound, toScaled } from "./invoice-math.ts";
import { fromPaisa, toPaisa, type AmountInput } from "./money.ts";

const rateOf = (value: AmountInput | null | undefined, label: string) =>
  value === null || value === undefined || String(value).trim() === "" ? 0n : toScaled(value, 4, label);

export function suggestWithholding(
  amount: AmountInput,
  vdsRate: AmountInput | null | undefined,
  tdsRate: AmountInput | null | undefined,
): { vds: string; tds: string; net: string } {
  const gross = toPaisa(amount);
  if (gross <= 0n) return { vds: "0.00", tds: "0.00", net: fromPaisa(gross > 0n ? gross : 0n) };
  const r = rateOf(vdsRate, "VDS rate"); // percent × 10,000
  const t = rateOf(tdsRate, "TDS rate");
  const vds = r > 0n ? divRound(gross * r, 1_000_000n + r) : 0n;
  const tds = t > 0n ? divRound((gross - vds) * t, 1_000_000n) : 0n;
  return { vds: fromPaisa(vds), tds: fromPaisa(tds), net: fromPaisa(gross - vds - tds) };
}

/**
 * Settling part of a foreign bill: the BDT it clears from the payable (at the bill's rate),
 * the BDT it costs now (at today's rate), and the difference, a loss when positive.
 * Paying off what is left of a bill clears exactly the BDT left on it.
 */
export function foreignSettlement(input: {
  foreignAmount: AmountInput;
  foreignLeft: AmountInput;
  bdtLeft: AmountInput;
  billRate: AmountInput;
  paymentRate: AmountInput;
}): { cleared: string; paid: string; difference: string } {
  const amount = toPaisa(input.foreignAmount);
  const billRate = toScaled(input.billRate, 6, "Bill rate");
  const paymentRate = toScaled(input.paymentRate, 6, "Exchange rate");
  const cleared = amount === toPaisa(input.foreignLeft) ? toPaisa(input.bdtLeft) : divRound(amount * billRate, 1_000_000n);
  const paid = divRound(amount * paymentRate, 1_000_000n);
  return { cleared: fromPaisa(cleared), paid: fromPaisa(paid), difference: fromPaisa(paid - cleared) };
}
