import { test } from "node:test";
import assert from "node:assert/strict";
import { compareBalances, readOldTrialBalance, readSignedAmount } from "./books-compare.ts";

test("old amounts read with Dr and Cr, brackets and commas", () => {
  assert.deepEqual(["1,20,000 Dr", "5,000.50 Cr", "(500)", "-75", "300", "abc"].map(readSignedAmount), [12000000n, -500050n, -50000n, -7500n, 30000n, null]);
});

test("an old trial balance reads debit and credit columns, or one balance column, and skips its total row", () => {
  const rows = [
    { line: 2, values: { code: "1130", name: "Bank", debit: "8,50,000", credit: "", balance: "" } },
    { line: 3, values: { code: "", name: "Share capital", debit: "", credit: "15,00,000", balance: "" } },
    { line: 4, values: { code: "", name: "Cash", debit: "", credit: "", balance: "25,000 Dr" } },
    { line: 5, values: { code: "", name: "Grand Total", debit: "8,75,000", credit: "15,00,000", balance: "" } },
    { line: 6, values: { code: "", name: "Loan", debit: "", credit: "", balance: "lots" } },
  ];
  const { balances, problems } = readOldTrialBalance(rows);
  assert.deepEqual(balances.map((b) => [b.code || b.name, b.balance]), [["1130", 85000000n], ["Share capital", -150000000n], ["Cash", 2500000n]]);
  assert.deepEqual(problems, [{ line: 6, message: "The amount for Loan is not a number." }]);
});

test("balances line up by key; differences come first and zero rows drop out", () => {
  const r = compareBalances(
    [
      { key: "1130", label: "Bank", balance: 85000000n },
      { key: "3100", label: "Share capital", balance: -150000000n },
      { key: "9999", label: "Suspense", balance: 100000n },
      { key: "6200", label: "Rent", balance: 0n },
    ],
    [
      { key: "1130", label: "1130 Bank account (main)", balance: 85000000n },
      { key: "3100", label: "3100 Share capital", balance: -149000000n },
      { key: "1110", label: "1110 Cash in hand", balance: 500000n },
    ],
  );
  assert.deepEqual(
    r.rows.map((x) => [x.key, x.status, x.old, x.ours, x.difference]),
    [
      ["3100", "DIFFERENT", "-1500000.00", "-1490000.00", "10000.00"],
      ["9999", "ONLY_OLD", "1000.00", null, "-1000.00"],
      ["1110", "ONLY_OURS", null, "5000.00", "5000.00"],
      ["1130", "MATCH", "850000.00", "850000.00", "0.00"],
    ],
  );
  assert.deepEqual([r.matched, r.differences, r.agrees], [1, 3, false]);
});
