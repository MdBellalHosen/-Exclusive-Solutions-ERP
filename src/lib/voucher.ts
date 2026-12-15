import { fromPaisa, toPaisa, type AmountInput } from "./money.ts";

/** Prefixes used in voucher numbers. Keys match the `VoucherType` enum in the database. */
export const VOUCHER_PREFIX = {
  PAYMENT: "PV",
  RECEIPT: "RV",
  JOURNAL: "JV",
  CONTRA: "CV",
  SALES: "SV",
  PURCHASE: "PU",
  CREDIT_NOTE: "CN",
  DEBIT_NOTE: "DN",
} as const;

export type VoucherType = keyof typeof VOUCHER_PREFIX;

/** "PV-2627-00001": type prefix, fiscal year code, 5-digit sequence. */
export function formatVoucherNumber(
  type: VoucherType,
  fiscalYearCode: string,
  sequence: number,
): string {
  if (!Number.isInteger(sequence) || sequence < 1) {
    throw new RangeError(`Sequence must be a positive whole number, got ${sequence}`);
  }
  return `${VOUCHER_PREFIX[type]}-${fiscalYearCode}-${String(sequence).padStart(5, "0")}`;
}

export type VoucherLineInput = {
  accountId: string;
  debit?: AmountInput | null;
  credit?: AmountInput | null;
};

export type VoucherCheck = {
  ok: boolean;
  errors: string[];
  totalDebit: string;
  totalCredit: string;
};

/**
 * Checks voucher lines before they can be saved or posted (PRD VCH-3):
 * at least two lines, each line either a debit or a credit, and
 * total debit equal to total credit.
 */
export function checkVoucherLines(lines: readonly VoucherLineInput[]): VoucherCheck {
  const errors: string[] = [];
  let totalDebit = 0n;
  let totalCredit = 0n;

  if (lines.length < 2) errors.push("A voucher needs at least two lines.");

  lines.forEach((line, i) => {
    const label = `Line ${i + 1}`;
    let debit = 0n;
    let credit = 0n;
    try {
      debit = toPaisa(line.debit ?? 0);
      credit = toPaisa(line.credit ?? 0);
    } catch {
      errors.push(`${label}: the amount is not a valid number.`);
      return;
    }

    if (!line.accountId) errors.push(`${label}: choose an account.`);
    if (debit < 0n || credit < 0n) errors.push(`${label}: amounts cannot be negative.`);
    if (debit > 0n && credit > 0n) errors.push(`${label}: enter a debit or a credit, not both.`);
    if (debit === 0n && credit === 0n) errors.push(`${label}: enter a debit or a credit amount.`);

    totalDebit += debit;
    totalCredit += credit;
  });

  if (totalDebit !== totalCredit) {
    errors.push(
      `Total debit ${fromPaisa(totalDebit)} does not equal total credit ${fromPaisa(totalCredit)}.`,
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    totalDebit: fromPaisa(totalDebit),
    totalCredit: fromPaisa(totalCredit),
  };
}
