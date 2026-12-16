/**
 * Comparing this system with the old books (PRD go-live gates): the old trial balance, or what each
 * customer or supplier owes, read from a CSV and matched against the balances here.
 */
import { parseStatementAmount } from "./bank-csv.ts";
import type { Column, ImportRow } from "./import-templates.ts";
import { fromPaisa } from "./money.ts";

export const OLD_TRIAL_BALANCE_COLUMNS: readonly Column[] = [
  { key: "code", header: "Code", aliases: ["account code", "ledger code", "a/c code"], example: "1130" },
  { key: "name", header: "Account", aliases: ["account name", "ledger", "ledger name", "particulars", "name"], example: "Bank account (main)" },
  { key: "debit", header: "Debit", aliases: ["dr", "debit balance", "closing debit"], example: "850000" },
  { key: "credit", header: "Credit", aliases: ["cr", "credit balance", "closing credit"], example: "" },
  { key: "balance", header: "Balance", aliases: ["closing balance", "amount"], example: "" },
];

export const PARTY_BALANCE_COLUMNS: readonly Column[] = [
  { key: "name", header: "Name", required: true, aliases: ["customer", "supplier", "party", "ledger", "particulars"], example: "Meghna Dyeing Ltd" },
  { key: "balance", header: "Balance", required: true, aliases: ["closing balance", "amount", "due", "outstanding"], example: "230000" },
];

/** "1,20,000 Dr" → +, "5,000 Cr" → −, "(500)" → −; null when unreadable. In paisa. */
export function readSignedAmount(value: string): bigint | null {
  const text = value.trim();
  const suffix = /\s*(dr|cr)\.?$/i.exec(text);
  const amount = parseStatementAmount(suffix ? text.slice(0, suffix.index) : text);
  if (amount === null) return null;
  if (!suffix) return amount;
  const abs = amount < 0n ? -amount : amount;
  return suffix[1].toLowerCase() === "cr" ? -abs : abs;
}

export type OldBalance = { line: number; code: string; name: string; balance: bigint };

/** Rows of an old trial balance: debit positive. Problems are reported by row. */
export function readOldTrialBalance(rows: ImportRow[]): { balances: OldBalance[]; problems: { line: number; message: string }[] } {
  const balances: OldBalance[] = [];
  const problems: { line: number; message: string }[] = [];
  for (const row of rows) {
    const { code, name, debit, credit, balance } = row.values;
    if (!code && !name) {
      problems.push({ line: row.line, message: "No account code or name." });
      continue;
    }
    // A total row from the old system is not an account.
    if (!code && /^(grand\s+)?total/i.test(name)) continue;
    let value: bigint | null;
    if (debit || credit) {
      const d = debit ? readSignedAmount(debit) : 0n;
      const c = credit ? readSignedAmount(credit) : 0n;
      value = d === null || c === null ? null : d - c;
    } else value = balance ? readSignedAmount(balance) : 0n;
    if (value === null) {
      problems.push({ line: row.line, message: `The amount for ${code || name} is not a number.` });
      continue;
    }
    balances.push({ line: row.line, code, name, balance: value });
  }
  return { balances, problems };
}

export type Balance = { key: string; label: string; balance: bigint };
export type ComparedRow = {
  key: string;
  label: string;
  old: string | null;
  ours: string | null;
  difference: string;
  status: "MATCH" | "DIFFERENT" | "ONLY_OLD" | "ONLY_OURS";
};

/** Lines the two lists up by key. Rows that are zero on both sides are left out. */
export function compareBalances(old: Balance[], ours: Balance[]) {
  const oursByKey = new Map(ours.map((b) => [b.key, b]));
  const used = new Set<string>();
  const rows: ComparedRow[] = [];
  let oldTotal = 0n;
  let oursTotal = 0n;
  for (const o of old) {
    const mine = oursByKey.get(o.key);
    if (mine) used.add(o.key);
    const here = mine?.balance ?? 0n;
    oldTotal += o.balance;
    oursTotal += here;
    if (o.balance === 0n && here === 0n) continue;
    rows.push({
      key: o.key,
      label: mine?.label ?? o.label,
      old: fromPaisa(o.balance),
      ours: mine ? fromPaisa(here) : null,
      difference: fromPaisa(here - o.balance),
      status: !mine ? "ONLY_OLD" : here === o.balance ? "MATCH" : "DIFFERENT",
    });
  }
  for (const mine of ours) {
    if (used.has(mine.key) || mine.balance === 0n) continue;
    oursTotal += mine.balance;
    rows.push({ key: mine.key, label: mine.label, old: null, ours: fromPaisa(mine.balance), difference: fromPaisa(mine.balance), status: "ONLY_OURS" });
  }
  const order = { DIFFERENT: 0, ONLY_OLD: 1, ONLY_OURS: 2, MATCH: 3 } as const;
  rows.sort((a, b) => order[a.status] - order[b.status] || a.label.localeCompare(b.label));
  const differences = rows.filter((r) => r.status !== "MATCH").length;
  return {
    rows,
    matched: rows.length - differences,
    differences,
    oldTotal: fromPaisa(oldTotal),
    oursTotal: fromPaisa(oursTotal),
    agrees: differences === 0,
  };
}
