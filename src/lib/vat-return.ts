/**
 * Mushak 9.1 VAT return figures (PRD TAX-7), worked out from the period's posted documents.
 * Pure helpers in paisa; the queries are in src/modules/tax/books.ts.
 *
 * Note numbers follow the NBR form: Part 3 supplies (1–9), Part 4 purchases (10–23),
 * Part 5 increasing adjustments (24–28), Part 6 decreasing adjustments (29–33) and
 * Part 7 net payable VAT for the period (34 = 9c − 23b + 28 − 33).
 */
import { fromPaisa } from "./money.ts";

export const STANDARD_VAT_CODE = "VAT-STD";

export type SupplyNote = 1 | 2 | 3 | 4 | 7;
export type PurchaseNote = 12 | 13 | 14 | 15 | 16 | 17 | 21 | 22;

export const NOTE_LABELS: Record<number, string> = {
  1: "Zero rated goods/service: direct export",
  2: "Zero rated goods/service: deemed export",
  3: "Exempted goods/service",
  4: "Standard rated goods/service",
  7: "Goods/service other than standard rate",
  9: "Total sales value and total payable taxes",
  12: "Exempted goods/service: local purchase",
  13: "Exempted goods/service: import",
  14: "Standard rated goods/service: local purchase",
  15: "Standard rated goods/service: import",
  16: "Goods/service other than standard rate: local purchase",
  17: "Goods/service other than standard rate: import",
  21: "Not admissible for credit: local purchase",
  22: "Not admissible for credit: import",
  23: "Total input tax credit",
  24: "VAT deducted at source by us from suppliers' bills (Mushak 6.6 issued)",
  25: "Payment not made through banking channel",
  26: "Issuance of debit note",
  27: "Any other increasing adjustment",
  28: "Total increasing adjustment",
  29: "VAT deducted at source from supplies we delivered (Mushak 6.6 received)",
  30: "Advance tax paid at import stage",
  31: "Issuance of credit note",
  32: "Any other decreasing adjustment",
  33: "Total decreasing adjustment",
  34: "Net payable VAT for the tax period (9c − 23b + 28 − 33)",
};

type Rate = { code: string; rate: string | number } | null;

const isExemptCode = (code: string) => /EXEMPT/i.test(code);
const isZero = (rate: string | number) => Number(rate) === 0;

/** The Part 3 note a sales line belongs to, by its VAT rate. A line with no rate is exempt. */
export function supplyNote(rate: Rate): SupplyNote {
  if (!rate || isExemptCode(rate.code)) return 3;
  if (rate.code === STANDARD_VAT_CODE) return 4;
  if (isZero(rate.rate)) return 2;
  return 7;
}

/** The Part 4 note a purchase line belongs to. */
export function purchaseNote(line: { rate: Rate; vat: bigint; claimable: boolean; imported: boolean }): PurchaseNote {
  if (line.vat === 0n || !line.rate || isExemptCode(line.rate.code) || isZero(line.rate.rate)) return line.imported ? 13 : 12;
  if (!line.claimable) return line.imported ? 22 : 21;
  if (line.rate.code === STANDARD_VAT_CODE) return line.imported ? 15 : 14;
  return line.imported ? 17 : 16;
}

/** Notes whose VAT counts as input tax credit (note 23). */
const CREDIT_NOTES = [10, 11, 14, 15, 16, 17] as const;

export type NoteFigures = { value: bigint; sd: bigint; vat: bigint };
export type ReturnInput = {
  supplies: Map<number, NoteFigures>;
  purchases: Map<number, NoteFigures>;
  /** Notes 24–27 and 29–32: VAT only. */
  adjustments: Map<number, bigint>;
};

export type ReturnLine = { note: number; label: string; value: string | null; sd: string | null; vat: string };

/** Totals and the net payable VAT, as display rows. */
export function buildReturn(input: ReturnInput) {
  const figures = (map: Map<number, NoteFigures>, note: number) => map.get(note) ?? { value: 0n, sd: 0n, vat: 0n };
  const adj = (note: number) => input.adjustments.get(note) ?? 0n;
  const line = (note: number, f: NoteFigures, withSd: boolean): ReturnLine => ({
    note,
    label: NOTE_LABELS[note],
    value: fromPaisa(f.value),
    sd: withSd ? fromPaisa(f.sd) : null,
    vat: fromPaisa(f.vat),
  });

  const supplyNotes = [1, 2, 3, 4, 7];
  const total9 = supplyNotes.reduce(
    (t, n) => {
      const f = figures(input.supplies, n);
      return { value: t.value + f.value, sd: t.sd + f.sd, vat: t.vat + f.vat };
    },
    { value: 0n, sd: 0n, vat: 0n },
  );
  const purchaseNotes = [12, 13, 14, 15, 16, 17, 21, 22];
  const credit = CREDIT_NOTES.reduce((t, n) => t + figures(input.purchases, n).vat, 0n);
  const increasing = adj(24) + adj(25) + adj(26) + adj(27);
  const decreasing = adj(29) + adj(30) + adj(31) + adj(32);
  const net = total9.vat - credit + increasing - decreasing;

  return {
    supplies: [...supplyNotes.map((n) => line(n, figures(input.supplies, n), true)), line(9, total9, true)],
    purchases: [
      ...purchaseNotes.map((n) => line(n, figures(input.purchases, n), false)),
      { note: 23, label: NOTE_LABELS[23], value: null, sd: null, vat: fromPaisa(credit) },
    ],
    increasing: [24, 25, 26, 27].map((n) => ({ note: n, label: NOTE_LABELS[n], value: null, sd: null, vat: fromPaisa(adj(n)) }))
      .concat([{ note: 28, label: NOTE_LABELS[28], value: null, sd: null, vat: fromPaisa(increasing) }]),
    decreasing: [29, 30, 31, 32].map((n) => ({ note: n, label: NOTE_LABELS[n], value: null, sd: null, vat: fromPaisa(adj(n)) }))
      .concat([{ note: 33, label: NOTE_LABELS[33], value: null, sd: null, vat: fromPaisa(decreasing) }]),
    netPayable: fromPaisa(net),
  };
}

/** "2026-12" → the month's first and last day and a label. */
export function monthBounds(month: string): { from: string; to: string; label: string } {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) throw new RangeError("Choose a month.");
  const year = Number(match[1]);
  const m = Number(match[2]);
  if (m < 1 || m > 12) throw new RangeError("Choose a month.");
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const pad = (n: number) => String(n).padStart(2, "0");
  const label = new Date(Date.UTC(year, m - 1, 1)).toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  return { from: `${year}-${pad(m)}-01`, to: `${year}-${pad(m)}-${pad(last)}`, label };
}

/** Rows as CSV that Excel opens with Bangla text intact (UTF-8 with a byte-order mark). */
export function toCsv(rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  const cell = (value: string | number | null | undefined) => {
    let text = value === null || value === undefined ? "" : String(value);
    // A name like "=HYPERLINK(...)" must stay text, not become a formula; plain numbers stay numbers.
    if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return `﻿${rows.map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}
