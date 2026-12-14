/**
 * Purchase bill arithmetic in integer paisa (PRD AP-2, AP-5).
 *
 * Lines are in the bill's currency. For a foreign bill each line's value is converted to
 * BDT at the bill's exchange rate and rounded to the paisa; the bill's BDT total is the sum
 * of those rounded lines, so the ledger always balances. Foreign bills carry no VAT: VAT on
 * imports is paid at customs and entered with the clearing costs.
 */
import { divRound, lineAmounts, toScaled } from "./invoice-math.ts";
import { fromPaisa, toPaisa, type AmountInput } from "./money.ts";

export type BillLineInput = {
  quantity: AmountInput;
  unitPrice: AmountInput;
  /** Percent, e.g. "15". */
  vatRate?: AmountInput | null;
};

export type BillLineAmounts = {
  /** In the bill's currency. */
  net: string;
  vat: string;
  total: string;
  /** In BDT. */
  netBdt: string;
  vatBdt: string;
};

export type BillAmounts = {
  lines: BillLineAmounts[];
  /** Total in the bill's currency; null for a BDT bill. */
  foreignTotal: string | null;
  /** BDT. */
  subtotal: string;
  vatTotal: string;
  total: string;
};

/** "117.45" → 117450000n (BDT per unit, 6 decimals). Throws RangeError unless more than zero. */
export function parseFxRate(value: AmountInput): bigint {
  const rate = toScaled(value, 6, "Exchange rate");
  if (rate <= 0n) throw new RangeError("Enter the exchange rate: Taka per unit of the bill's currency.");
  return rate;
}

/** Converts an amount in a foreign currency to BDT at a rate (6 decimals), rounded to the paisa. */
export function toBdt(amount: AmountInput, fxRate: bigint): string {
  return fromPaisa(divRound(toPaisa(amount) * fxRate, 1_000_000n));
}

export function billAmounts(lines: readonly BillLineInput[], currency = "BDT", fxRate: AmountInput | null = null): BillAmounts {
  const foreign = currency !== "BDT";
  const rate = foreign ? parseFxRate(fxRate ?? "") : 1_000_000n;
  let foreignTotal = 0n;
  let subtotal = 0n;
  let vatTotal = 0n;

  const result = lines.map((line) => {
    if (foreign && line.vatRate !== null && line.vatRate !== undefined && String(line.vatRate).trim() !== "" && Number(line.vatRate) !== 0) {
      throw new RangeError("A foreign bill has no VAT. Enter import VAT with the customs and clearing costs.");
    }
    const amounts = lineAmounts({ quantity: line.quantity, unitPrice: line.unitPrice, vatRate: foreign ? null : line.vatRate });
    const net = toPaisa(amounts.net);
    const vat = toPaisa(amounts.vat);
    const netBdt = foreign ? divRound(net * rate, 1_000_000n) : net;
    foreignTotal += net + vat;
    subtotal += netBdt;
    vatTotal += vat;
    return { net: amounts.net, vat: amounts.vat, total: amounts.total, netBdt: fromPaisa(netBdt), vatBdt: amounts.vat };
  });

  return {
    lines: result,
    foreignTotal: foreign ? fromPaisa(foreignTotal) : null,
    subtotal: fromPaisa(subtotal),
    vatTotal: fromPaisa(vatTotal),
    total: fromPaisa(subtotal + vatTotal),
  };
}
