import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReturn, monthBounds, purchaseNote, supplyNote, toCsv, type NoteFigures } from "./vat-return.ts";

const std = { code: "VAT-STD", rate: "15" };

test("sales lines go to the note of their VAT rate", () => {
  assert.equal(supplyNote(std), 4);
  assert.equal(supplyNote({ code: "VAT-EXEMPT", rate: "0" }), 3);
  assert.equal(supplyNote(null), 3);
  assert.equal(supplyNote({ code: "VAT-ZERO", rate: "0" }), 2);
  assert.equal(supplyNote({ code: "VAT-7.5", rate: "7.5" }), 7);
});

test("purchase lines go to the note of their rate, origin and whether credit is allowed", () => {
  assert.equal(purchaseNote({ rate: std, vat: 1500n, claimable: true, imported: false }), 14);
  assert.equal(purchaseNote({ rate: std, vat: 1500n, claimable: true, imported: true }), 15);
  assert.equal(purchaseNote({ rate: std, vat: 1500n, claimable: false, imported: false }), 21);
  assert.equal(purchaseNote({ rate: { code: "VAT-10", rate: "10" }, vat: 1000n, claimable: true, imported: false }), 16);
  assert.equal(purchaseNote({ rate: null, vat: 0n, claimable: true, imported: false }), 12);
  assert.equal(purchaseNote({ rate: null, vat: 0n, claimable: false, imported: true }), 13);
});

test("the return adds up its parts and nets them as 9c − 23b + 28 − 33", () => {
  const f = (value: bigint, vat: bigint): NoteFigures => ({ value, sd: 0n, vat });
  const r = buildReturn({
    supplies: new Map([
      [4, f(100000000n, 15000000n)],
      [3, f(2000000n, 0n)],
    ]),
    purchases: new Map([
      [14, f(40000000n, 6000000n)],
      [15, f(30000000n, 4500000n)],
      [21, f(1000000n, 150000n)],
    ]),
    adjustments: new Map([
      [24, 300000n],
      [29, 1000000n],
      [30, 1500000n],
      [31, 450000n],
    ]),
  });
  assert.deepEqual(r.supplies.at(-1), { note: 9, label: r.supplies.at(-1)!.label, value: "1020000.00", sd: "0.00", vat: "150000.00" });
  assert.equal(r.purchases.at(-1)?.vat, "105000.00"); // 14 + 15; note 21 is not credit
  assert.equal(r.increasing.at(-1)?.vat, "3000.00");
  assert.equal(r.decreasing.at(-1)?.vat, "29500.00");
  assert.equal(r.netPayable, "18500.00"); // 150,000 − 105,000 + 3,000 − 29,500
});

test("months have their own first and last day", () => {
  assert.deepEqual(monthBounds("2026-12"), { from: "2026-12-01", to: "2026-12-31", label: "December 2026" });
  assert.deepEqual(monthBounds("2028-02").to, "2028-02-29");
  assert.throws(() => monthBounds("2026-13"), RangeError);
});

test("CSV quotes what needs quoting and keeps formulas as text", () => {
  const csv = toCsv([
    ["Name", "Amount"],
    ['Rahman "& Sons", Ltd', "-1500.00"],
    ["=HYPERLINK(\"x\")", 12],
  ]);
  assert.equal(csv, '﻿Name,Amount\r\n"Rahman ""& Sons"", Ltd",-1500.00\r\n"\'=HYPERLINK(""x"")",12\r\n');
});
