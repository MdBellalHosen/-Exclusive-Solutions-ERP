/**
 * Reads the voucher form's JSON payload safely on the server.
 * Blank rows are dropped; everything else is passed on for the ledger service to check.
 */
import { MANUAL_VOUCHER_TYPES, type ManualVoucherType, type VoucherLineInput } from "../modules/ledger/types.ts";

export const MAX_VOUCHER_LINES = 200;

export type VoucherFormLine = {
  accountId: string;
  debit: string;
  credit: string;
  partyId: string;
  projectId: string;
  narration: string;
};

export type VoucherFormValues = {
  type: ManualVoucherType;
  date: string;
  narration: string;
  reference: string;
  lines: VoucherFormLine[];
};

export type ParsedVoucherForm =
  | {
      ok: true;
      value: {
        type: ManualVoucherType;
        date: string;
        narration: string;
        reference: string;
        lines: VoucherLineInput[];
      };
    }
  | { ok: false; error: string };

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isManualType(value: string): value is ManualVoucherType {
  return (MANUAL_VOUCHER_TYPES as readonly string[]).includes(value);
}

export function parseVoucherPayload(raw: unknown): ParsedVoucherForm {
  if (typeof raw !== "string" || raw === "") return { ok: false, error: "The form was empty. Reload and try again." };

  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, error: "The form could not be read. Reload and try again." };
  }
  if (typeof data !== "object" || data === null) {
    return { ok: false, error: "The form could not be read. Reload and try again." };
  }
  const form = data as Record<string, unknown>;

  const type = text(form.type);
  if (!isManualType(type)) return { ok: false, error: "Choose the voucher type." };

  const date = text(form.date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: "Choose the voucher date." };

  if (!Array.isArray(form.lines)) return { ok: false, error: "Add at least two lines." };
  if (form.lines.length > MAX_VOUCHER_LINES) {
    return { ok: false, error: `A voucher can have at most ${MAX_VOUCHER_LINES} lines.` };
  }

  const lines: VoucherLineInput[] = [];
  for (const item of form.lines) {
    if (typeof item !== "object" || item === null) continue;
    const line = item as Record<string, unknown>;
    const accountId = text(line.accountId);
    const debit = text(line.debit);
    const credit = text(line.credit);
    if (!accountId && !debit && !credit) continue; // a blank row
    lines.push({
      accountId,
      debit,
      credit,
      partyId: text(line.partyId) || null,
      projectId: text(line.projectId) || null,
      narration: text(line.narration) || null,
    });
  }

  return {
    ok: true,
    value: { type, date, narration: text(form.narration), reference: text(form.reference), lines },
  };
}
