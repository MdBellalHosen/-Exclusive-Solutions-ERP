/**
 * Money helpers for Bangladeshi Taka.
 *
 * Amounts are handled as integer paisa (bigint, 1 Taka = 100 paisa) so no
 * floating-point error can enter the books. Prisma `Decimal` values can be
 * passed in as strings with `value.toString()`.
 */

export type AmountInput = string | number;

const AMOUNT_PATTERN = /^([+-])?(\d*)(?:\.(\d*))?$/;
const MAX_SAFE_NUMBER_AMOUNT = 1e15;

/**
 * Converts an amount in Taka to integer paisa, rounding half away from zero.
 * Accepts strings such as "12,34,567.50" or "-100" and finite numbers.
 */
export function toPaisa(value: AmountInput): bigint {
  let text: string;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || Math.abs(value) >= MAX_SAFE_NUMBER_AMOUNT) {
      throw new RangeError(`Amount out of range: ${value}`);
    }
    // toFixed(6) recovers the intended decimal for values such as 1.005.
    text = value.toFixed(6);
  } else {
    text = value.trim().replace(/,/g, "");
  }

  const match = AMOUNT_PATTERN.exec(text);
  if (!match || (match[2] === "" && (match[3] ?? "") === "")) {
    throw new TypeError(`Not a valid amount: "${value}"`);
  }

  const [, sign, wholeDigits, fractionDigits = ""] = match;
  const fraction = fractionDigits.padEnd(3, "0");
  let paisa = BigInt(wholeDigits || "0") * 100n + BigInt(fraction.slice(0, 2));
  if (Number(fraction[2]) >= 5) paisa += 1n;
  return sign === "-" && paisa !== 0n ? -paisa : paisa;
}

/** Converts integer paisa to a plain decimal string such as "1234567.50" (for the database). */
export function fromPaisa(paisa: bigint): string {
  const negative = paisa < 0n;
  const abs = negative ? -paisa : paisa;
  const whole = abs / 100n;
  const fraction = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole}.${fraction}`;
}

/** Adds amounts exactly and returns the total as a decimal string. */
export function sumAmounts(values: readonly AmountInput[]): string {
  return fromPaisa(values.reduce<bigint>((total, value) => total + toPaisa(value), 0n));
}

/** Groups digits the South Asian way: 1234567 → "12,34,567". */
export function groupLakh(digits: string): string {
  if (digits.length <= 3) return digits;
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3).replace(/\B(?=(\d{2})+$)/g, ",");
  return `${rest},${lastThree}`;
}

export type FormatTakaOptions = {
  /** Show the ৳ sign. Default true. */
  symbol?: boolean;
  /** 2 shows paisa, 0 rounds to whole Taka. Default 2. */
  decimals?: 0 | 2;
  /** How to show a negative amount. Default "minus". */
  negative?: "minus" | "brackets";
};

/** Formats an amount as Taka with lakh/crore grouping: "৳12,34,567.50". */
export function formatTaka(value: AmountInput, options: FormatTakaOptions = {}): string {
  const { symbol = true, decimals = 2, negative = "minus" } = options;
  let paisa = toPaisa(value);
  const isNegative = paisa < 0n;
  if (isNegative) paisa = -paisa;

  if (decimals === 0) {
    paisa = ((paisa + 50n) / 100n) * 100n;
  }

  const whole = groupLakh((paisa / 100n).toString());
  const fraction = (paisa % 100n).toString().padStart(2, "0");
  const body = `${symbol ? "৳" : ""}${whole}${decimals === 2 ? `.${fraction}` : ""}`;

  if (!isNegative || (decimals === 0 && paisa === 0n)) return body;
  return negative === "brackets" ? `(${body})` : `-${body}`;
}

const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];

const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function belowHundred(n: number): string {
  if (n < 20) return ONES.at(n) ?? "";
  const tens = TENS.at(Math.floor(n / 10)) ?? "";
  const ones = ONES.at(n % 10) ?? "";
  return ones ? `${tens} ${ones}` : tens;
}

function belowThousand(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (hundreds) parts.push(`${ONES.at(hundreds)} Hundred`);
  if (rest) parts.push(belowHundred(rest));
  return parts.join(" ");
}

/** Whole number in words using crore, lakh and thousand. */
function wholeInWords(value: bigint): string {
  if (value === 0n) return "Zero";
  const parts: string[] = [];
  let n = value;

  const crore = n / 10_000_000n;
  n %= 10_000_000n;
  const lakh = Number(n / 100_000n);
  n %= 100_000n;
  const thousand = Number(n / 1_000n);
  const rest = Number(n % 1_000n);

  if (crore > 0n) parts.push(`${wholeInWords(crore)} Crore`);
  if (lakh) parts.push(`${belowHundred(lakh)} Lakh`);
  if (thousand) parts.push(`${belowHundred(thousand)} Thousand`);
  if (rest) parts.push(belowThousand(rest));
  return parts.join(" ");
}

/**
 * Amount in words for vouchers, invoices and cheques:
 * 1234567.50 → "Taka Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven and Fifty Paisa Only".
 */
export function amountInWords(value: AmountInput): string {
  let paisa = toPaisa(value);
  const isNegative = paisa < 0n;
  if (isNegative) paisa = -paisa;

  const taka = paisa / 100n;
  const remainder = Number(paisa % 100n);

  let words = `Taka ${wholeInWords(taka)}`;
  if (remainder) words += ` and ${belowHundred(remainder)} Paisa`;
  return `${isNegative ? "Minus " : ""}${words} Only`;
}
