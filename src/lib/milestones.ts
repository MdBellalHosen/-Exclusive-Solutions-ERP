/**
 * Milestone billing (PRD AR-3): a project's contract value split into milestones,
 * e.g. 30% advance, 50% on delivery, 15% on commissioning, 5% at the end.
 * Percents have up to 2 decimals and are kept as hundredths of a percent.
 */
import { divRound, toScaled } from "./invoice-math.ts";
import { fromPaisa, toPaisa, type AmountInput } from "./money.ts";

/** "30" → 3000n, "12.5" → 1250n. Throws RangeError when it is not a percent from 0.01 to 100. */
export function parsePercent(value: AmountInput, label = "Percent"): bigint {
  const hundredths = toScaled(value, 2, label);
  if (hundredths <= 0n) throw new RangeError(`${label} must be more than 0%.`);
  if (hundredths > 10000n) throw new RangeError(`${label} cannot be more than 100%.`);
  return hundredths;
}

export type MilestonePlan = {
  percent: AmountInput;
  /** The amount already invoiced for this milestone; it is never recalculated. */
  invoicedAmount?: AmountInput | null;
};

/**
 * Each milestone's amount: contract value × percent, rounded to the paisa.
 * Invoiced milestones keep their amount. When the percents add up to exactly 100%,
 * the last milestone not yet invoiced takes the rounding difference, so the amounts
 * add up to the contract value.
 */
export function milestoneAmounts(contractValue: AmountInput, milestones: readonly MilestonePlan[]): string[] {
  const contract = toPaisa(contractValue);
  if (contract < 0n) throw new RangeError("The contract value cannot be negative.");

  const percents = milestones.map((m, i) => parsePercent(m.percent, `Milestone ${i + 1}`));
  const totalPercent = percents.reduce((sum, p) => sum + p, 0n);
  if (totalPercent > 10000n) {
    throw new RangeError(`The milestones add up to ${formatPercent(totalPercent)}%, more than 100%.`);
  }

  const invoiced = milestones.map(
    (m) => m.invoicedAmount !== null && m.invoicedAmount !== undefined && String(m.invoicedAmount).trim() !== "",
  );
  const amounts = milestones.map((m, i) =>
    invoiced[i] ? toPaisa(m.invoicedAmount as AmountInput) : divRound(contract * percents[i], 10000n),
  );

  if (totalPercent === 10000n) {
    const last = invoiced.lastIndexOf(false);
    if (last >= 0) {
      const others = amounts.reduce((sum, amount, i) => (i === last ? sum : sum + amount), 0n);
      if (contract - others >= 0n) amounts[last] = contract - others;
    }
  }
  return amounts.map(fromPaisa);
}

/** 3000n → "30", 1250n → "12.5", 333n → "3.33". */
export function formatPercent(hundredths: bigint): string {
  const whole = hundredths / 100n;
  const fraction = (hundredths % 100n).toString().padStart(2, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : String(whole);
}

/** The date retention falls due: commissioning date plus the defect liability period. */
export function retentionReleaseDate(commissioningDate: string | null, months: number | null): string | null {
  if (!commissioningDate || months === null) return null;
  const [year, month, day] = commissioningDate.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().slice(0, 10);
}
