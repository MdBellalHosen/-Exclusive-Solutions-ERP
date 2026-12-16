import { test } from "node:test";
import assert from "node:assert/strict";
import { flattenChart } from "./chart-of-accounts.ts";

const accounts = flattenChart();
const byCode = new Map(accounts.map((account) => [account.code, account]));

test("account codes are four digits and unique", () => {
  for (const { code } of accounts) assert.match(code, /^\d{4}$/);
  assert.equal(byCode.size, accounts.length);
});

test("every child's parent exists and comes before it", () => {
  const seen = new Set<string>();
  for (const account of accounts) {
    if (account.parentCode) assert.ok(seen.has(account.parentCode), account.code);
    seen.add(account.code);
  }
});

test("flags sit only on leaf accounts, which take postings", () => {
  for (const account of accounts) {
    if (account.isGroup) assert.deepEqual(account.flags, [], account.code);
  }
});

test("all five account types are present", () => {
  const types = new Set(accounts.map((account) => account.type));
  assert.deepEqual([...types].sort(), ["ASSET", "EQUITY", "EXPENSE", "INCOME", "LIABILITY"]);
});

test("the accounts used by the project posting rules exist as leaves", () => {
  const required = {
    "1130": "isBank",
    "1210": "isReceivable",
    "1220": "isReceivable",
    "1410": "isTax",
    "1420": "isTax",
    "1430": "isTax",
    "2100": "isPayable",
    "2210": "isTax",
    "2220": "isTax",
    "2230": "isTax",
  } as const;

  for (const [code, flag] of Object.entries(required)) {
    const account = byCode.get(code);
    assert.ok(account, `missing ${code}`);
    assert.equal(account.isGroup, false, code);
    assert.ok(account.flags.includes(flag), `${code} should be ${flag}`);
  }

  for (const code of ["2110", "4100", "5100", "5200", "4910", "6910"]) {
    assert.equal(byCode.get(code)?.isGroup, false, code);
  }
});

test("every direct cost account counts against a project budget head", () => {
  for (const account of accounts) {
    if (account.parentCode === "5000") assert.ok(account.costHead, `${account.code} has no cost head`);
    if (account.costHead) {
      assert.equal(account.type, "EXPENSE", account.code);
      assert.equal(account.isGroup, false, account.code);
    }
  }
  assert.deepEqual(
    ["5100", "5150", "5160", "5300", "5500"].map((code) => byCode.get(code)?.costHead),
    ["EQUIPMENT", "STRUCTURE", "CABLING", "LABOUR", "TRANSPORT"],
  );
});
