/**
 * Turns the flat account list into display rows: parents before children,
 * each with its depth and a balance that adds up everything under a group.
 */
import { formatTaka, fromPaisa, toPaisa } from "./money.ts";

export type AccountRow = {
  id: string;
  parentId: string | null;
  code: string;
  name: string;
  type: string;
  isGroup: boolean;
  active: boolean;
};

export type TreeRow<T extends AccountRow = AccountRow> = T & {
  depth: number;
  /** Debit minus credit, including everything under a group. */
  balance: string;
};

export function buildAccountTree<T extends AccountRow>(
  accounts: readonly T[],
  balances: Readonly<Record<string, string>>,
): TreeRow<T>[] {
  const ids = new Set(accounts.map((account) => account.id));
  const children = new Map<string | null, T[]>();
  for (const account of accounts) {
    // An account whose parent is missing is shown at the top level rather than lost.
    const parent = account.parentId && ids.has(account.parentId) ? account.parentId : null;
    const list = children.get(parent) ?? [];
    list.push(account);
    children.set(parent, list);
  }
  for (const list of children.values()) list.sort((a, b) => a.code.localeCompare(b.code));

  const rows: TreeRow<T>[] = [];
  const visit = (account: T, depth: number): bigint => {
    const row: TreeRow<T> = { ...account, depth, balance: "0.00" };
    rows.push(row);
    let total = toPaisa(balances[account.id] ?? "0");
    for (const child of children.get(account.id) ?? []) total += visit(child, depth + 1);
    row.balance = fromPaisa(total);
    return total;
  };
  for (const root of children.get(null) ?? []) visit(root, 0);
  return rows;
}

/** "৳45,000.00 Dr", "৳1,200.00 Cr" or "—" for zero. */
export function balanceLabel(balance: string): string {
  const paisa = toPaisa(balance);
  if (paisa === 0n) return "—";
  return `${formatTaka(fromPaisa(paisa < 0n ? -paisa : paisa))} ${paisa > 0n ? "Dr" : "Cr"}`;
}
