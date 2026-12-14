export type LedgerErrorCode =
  | "NOT_FOUND"
  | "NOT_ALLOWED"
  | "INVALID_STATUS"
  | "INVALID_INPUT"
  | "UNBALANCED"
  | "INVALID_ACCOUNT"
  | "NO_FISCAL_YEAR"
  | "PERIOD_LOCKED"
  | "ALREADY_REVERSED"
  | "CONFLICT";

/** An expected business error. Its message is written for the person using the screen. */
export class LedgerError extends Error {
  readonly code: LedgerErrorCode;

  constructor(code: LedgerErrorCode, message: string) {
    super(message);
    this.name = "LedgerError";
    this.code = code;
  }
}

export function isLedgerError(error: unknown): error is LedgerError {
  return error instanceof LedgerError;
}
