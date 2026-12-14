/**
 * Invoice arithmetic in integer paisa, so every line and total matches to the paisa.
 *
 *   gross    = quantity × unit price
 *   net      = gross − discount        (the taxable value)
 *   VAT      = net × VAT rate
 *   total    = net + VAT
 *
 * Each step rounds half up to the paisa. Invoice totals are the sums of the rounded lines.
 */
import { fromPaisa, toPaisa, type AmountInput } from "./money.ts";

export type LineInput = {
  quantity: AmountInput;
  unitPrice: AmountInput;
  discount?: AmountInput | null;
  /** Percent, e.g. "15" for 15%. Up to 4 decimals. */
  vatRate?: AmountInput | null;
};

export type LineAmounts = { gross: string; discount: string; net: string; vat: string; total: string };

export type InvoiceAmounts = {
  subtotal: string;
  discountTotal: string;
  vatTotal: string;
  total: string;
  /** Held back until the defect liability period ends. */
  retention: string;
  /** What the customer owes now: total minus retention. */
  receivable: string;
};

/** Parses a non-negative decimal with up to `places` decimals into an integer of that scale. */
export function toScaled(value: AmountInput, places: number, label: string): bigint {
  const text = (typeof value === "number" ? value.toFixed(places + 2) : String(value)).trim().replace(/,/g, "");
  const match = /^(\d*)(?:\.(\d*))?$/.exec(text);
  if (!match || (match[1] === "" && (match[2] ?? "") === "")) throw new RangeError(`${label} is not a number.`);
  const fraction = (match[2] ?? "").padEnd(places + 1, "0");
  const scale = 10n ** BigInt(places);
  let scaled = BigInt(match[1] || "0") * scale + BigInt(fraction.slice(0, places) || "0");
  if (Number(fraction[places]) >= 5) scaled += 1n;
  return scaled;
}

/** a / b rounded half up, for non-negative a and positive b. */
export function divRound(a: bigint, b: bigint): bigint {
  return (a + b / 2n) / b;
}

function optionalAmount(value: AmountInput | null | undefined): AmountInput {
  return value === null || value === undefined || String(value).trim() === "" ? "0" : value;
}

export function lineAmounts(line: LineInput): LineAmounts {
  const quantity = toScaled(line.quantity, 3, "Quantity");
  if (quantity <= 0n) throw new RangeError("Quantity must be more than zero.");
  const price = toPaisa(line.unitPrice);
  if (price < 0n) throw new RangeError("Unit price cannot be negative.");
  const discount = toPaisa(optionalAmount(line.discount));
  if (discount < 0n) throw new RangeError("Discount cannot be negative.");
  const rate = toScaled(optionalAmount(line.vatRate), 4, "VAT rate");

  const gross = divRound(quantity * price, 1000n);
  if (discount > gross) throw new RangeError("Discount cannot be more than the line value.");
  const net = gross - discount;
  const vat = divRound(net * rate, 1_000_000n); // rate is percent × 10,000
  return {
    gross: fromPaisa(gross),
    discount: fromPaisa(discount),
    net: fromPaisa(net),
    vat: fromPaisa(vat),
    total: fromPaisa(net + vat),
  };
}

export function invoiceAmounts(
  lines: readonly LineInput[],
  retentionPercent: AmountInput | null = null,
): InvoiceAmounts {
  let gross = 0n;
  let discount = 0n;
  let vat = 0n;
  for (const line of lines) {
    const amounts = lineAmounts(line);
    gross += toPaisa(amounts.gross);
    discount += toPaisa(amounts.discount);
    vat += toPaisa(amounts.vat);
  }
  const total = gross - discount + vat;

  const percent = toScaled(optionalAmount(retentionPercent), 2, "Retention");
  if (percent > 10000n) throw new RangeError("Retention cannot be more than 100%.");
  const retention = divRound(total * percent, 10000n);

  return {
    subtotal: fromPaisa(gross),
    discountTotal: fromPaisa(discount),
    vatTotal: fromPaisa(vat),
    total: fromPaisa(total),
    retention: fromPaisa(retention),
    receivable: fromPaisa(total - retention),
  };
}
