/**
 * Reads a bank statement saved as CSV (PRD BNK-3). Bangladeshi banks export different layouts,
 * so columns are found by their headings: a date, a description, an optional reference or cheque
 * number, and either separate withdrawal / deposit columns or one signed amount, plus an optional
 * running balance. Save an Excel statement as CSV first.
 */
import { fromPaisa, toPaisa } from "./money.ts";

export type StatementRow = {
  date: string;
  description: string;
  reference: string | null;
  /** Money out of the account, per the bank. */
  withdrawal: string;
  /** Money into the account, per the bank. */
  deposit: string;
  balance: string | null;
};

export type ParsedStatement = { rows: StatementRow[]; errors: string[] };

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** Splits CSV text into rows of cells, handling quotes, escaped quotes and CRLF. */
/** Rows of cells. Blank rows are dropped unless `keepBlank`, which keeps row numbers as in the spreadsheet. */
export function splitCsv(text: string, options: { keepBlank?: boolean } = {}): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const input = text.replace(/^﻿/, "");
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && input[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return options.keepBlank ? rows : rows.filter((r) => r.some((c) => c.trim() !== ""));
}

/** "15/12/2026", "15-12-26", "2026-12-15", "15-Dec-2026", "15 Dec 2026" → "2026-12-15"; null if unreadable. */
export function parseStatementDate(value: string): string | null {
  const text = value.trim();
  let y: number, m: number, d: number;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if (match) [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  else if ((match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(text))) {
    [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else if ((match = /^(\d{1,2})[\s/-]([A-Za-z]{3})[A-Za-z]*[\s/-](\d{2,4})$/.exec(text))) {
    const month = MONTHS[match[2].toLowerCase()];
    if (!month) return null;
    [d, m, y] = [Number(match[1]), month, Number(match[3])];
  } else return null;
  if (y < 100) y += 2000;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

/** "1,23,456.50" → paisa; "(500.00)" and "-500" are negative; "" is zero. Null if unreadable. */
export function parseStatementAmount(value: string): bigint | null {
  let text = value.trim().replace(/[,\s৳]/g, "").replace(/^Tk\.?/i, "").replace(/^BDT/i, "");
  if (text === "" || text === "-") return 0n;
  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  let suffix: "DR" | "CR" | null = null;
  const tail = /(DR|CR)$/i.exec(text);
  if (tail) {
    suffix = tail[1].toUpperCase() as "DR" | "CR";
    text = text.slice(0, -2);
  }
  try {
    let paisa = toPaisa(text);
    if (negative) paisa = -paisa;
    if (suffix === "DR") paisa = -(paisa < 0n ? -paisa : paisa);
    return paisa;
  } catch {
    return null;
  }
}

type Columns = { date: number; description: number; reference: number; withdrawal: number; deposit: number; amount: number; balance: number };

function findColumns(header: string[]): Columns {
  const names = header.map((h) => h.trim().toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim());
  const find = (...patterns: RegExp[]) => names.findIndex((name) => patterns.some((p) => p.test(name)));
  return {
    date: find(/^(txn |transaction |trans |posting |value )?date$/, /date/),
    description: find(/description|particular|narration|details|remarks|transaction$/),
    reference: find(/cheque|chq|instrument|ref/),
    withdrawal: find(/withdraw|debit|^dr$|paid out|money out/),
    deposit: find(/deposit|credit|^cr$|paid in|money in/),
    amount: find(/^amount$|^amount bdt$|^txn amount$/),
    balance: find(/balance/),
  };
}

/** Reads statement rows; rows that cannot be read are reported, not guessed. */
export function parseBankStatement(text: string): ParsedStatement {
  const table = splitCsv(text);
  const errors: string[] = [];
  // The heading row is the first one with a date column and an amount column.
  const headerIndex = table.findIndex((row) => {
    const c = findColumns(row);
    return c.date >= 0 && (c.amount >= 0 || (c.withdrawal >= 0 && c.deposit >= 0));
  });
  if (headerIndex < 0) {
    return { rows: [], errors: ["No heading row found: the file needs a Date column and Withdrawal/Deposit (or Debit/Credit, or Amount) columns."] };
  }
  const cols = findColumns(table[headerIndex]);
  const rows: StatementRow[] = [];
  for (const [i, cells] of table.slice(headerIndex + 1).entries()) {
    const line = headerIndex + i + 2;
    const cell = (index: number) => (index >= 0 ? (cells[index] ?? "").trim() : "");
    const rawDate = cell(cols.date);
    if (/opening|closing|total|balance b\/?f|brought forward/i.test(cells.join(" ")) && !parseStatementDate(rawDate)) continue;
    const date = parseStatementDate(rawDate);
    if (!date) {
      errors.push(`Line ${line}: "${rawDate}" is not a date.`);
      continue;
    }
    let withdrawal = 0n;
    let deposit = 0n;
    if (cols.withdrawal >= 0 && cols.deposit >= 0) {
      const out = parseStatementAmount(cell(cols.withdrawal));
      const into = parseStatementAmount(cell(cols.deposit));
      if (out === null || into === null) {
        errors.push(`Line ${line}: the amount cannot be read.`);
        continue;
      }
      withdrawal = out < 0n ? -out : out;
      deposit = into < 0n ? -into : into;
    } else {
      const amount = parseStatementAmount(cell(cols.amount));
      if (amount === null) {
        errors.push(`Line ${line}: the amount cannot be read.`);
        continue;
      }
      if (amount < 0n) withdrawal = -amount;
      else deposit = amount;
    }
    if (withdrawal === 0n && deposit === 0n) continue;
    const balance = cols.balance >= 0 ? parseStatementAmount(cell(cols.balance)) : null;
    rows.push({
      date,
      description: cell(cols.description) || cell(cols.reference) || "(no description)",
      reference: cell(cols.reference) || null,
      withdrawal: fromPaisa(withdrawal),
      deposit: fromPaisa(deposit),
      balance: balance === null || cell(cols.balance) === "" ? null : fromPaisa(balance),
    });
  }
  return { rows, errors };
}
