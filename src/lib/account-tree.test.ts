import { test } from "node:test";
import assert from "node:assert/strict";
import { balanceLabel, buildAccountTree, type AccountRow } from "./account-tree.ts";

function account(id: string, parentId: string | null, isGroup = false): AccountRow {
  return { id, parentId, code: id, name: `Account ${id}`, type: "ASSET", isGroup, active: true };
}

const accounts = [
  account("1100", "1000", true),
  account("1000", null, true),
  account("1130", "1100"),
  account("1110", "1100"),
  account("1500", null, true),
  account("1510", "1500"),
  account("9999", "missing"),
];

test("parents come before children, in code order, with their depth", () => {
  const rows = buildAccountTree(accounts, {});
  assert.deepEqual(
    rows.map((row) => `${row.depth}:${row.code}`),
    ["0:1000", "1:1100", "2:1110", "2:1130", "0:1500", "1:1510", "0:9999"],
  );
});

test("a group's balance adds up everything under it", () => {
  const rows = buildAccountTree(accounts, { "1110": "500.25", "1130": "-100", "1510": "75000" });
  const balance = (code: string) => rows.find((row) => row.code === code)?.balance;
  assert.equal(balance("1110"), "500.25");
  assert.equal(balance("1100"), "400.25");
  assert.equal(balance("1000"), "400.25");
  assert.equal(balance("1500"), "75000.00");
});

test("balances read as debit or credit", () => {
  assert.equal(balanceLabel("45000"), "৳45,000.00 Dr");
  assert.equal(balanceLabel("-1200.5"), "৳1,200.50 Cr");
  assert.equal(balanceLabel("0.00"), "—");
});
