import { test } from "node:test";
import assert from "node:assert/strict";
import { budgetVsActual, margin, percentOf } from "./project-costing.ts";

test("percentages round to one decimal, half away from zero, and need a base", () => {
  assert.equal(percentOf(184n, 1000n), "18.4");
  assert.equal(percentOf(1n, 3n), "33.3");
  assert.equal(percentOf(2n, 3n), "66.7");
  assert.equal(percentOf(-30n, 1000n), "-3.0");
  assert.equal(percentOf(-1n, 2000n), "-0.1");
  assert.equal(percentOf(5n, 0n), null);
});

test("budget against actual keeps head order, skips empty heads and flags overruns", () => {
  const report = budgetVsActual(
    { EQUIPMENT: "800000", LABOUR: "120000", TRANSPORT: "30000" },
    { EQUIPMENT: "812500.50", LABOUR: "60000", OTHER: "4200" },
  );
  assert.deepEqual(
    report.lines.map((l) => [l.head, l.budget, l.actual, l.remaining, l.usedPercent, l.over]),
    [
      ["EQUIPMENT", "800000.00", "812500.50", "-12500.50", "101.6", true],
      ["LABOUR", "120000.00", "60000.00", "60000.00", "50.0", false],
      ["TRANSPORT", "30000.00", "0.00", "30000.00", "0.0", false],
      ["OTHER", "0.00", "4200.00", "-4200.00", null, true],
    ],
  );
  assert.deepEqual([report.budget, report.actual, report.remaining, report.usedPercent], ["950000.00", "876700.50", "73299.50", "92.3"]);
});

test("margin is revenue less cost as a share of revenue", () => {
  assert.deepEqual(margin(100000000n, 82000000n), { margin: "180000.00", marginPercent: "18.0" });
  assert.deepEqual(margin(100000000n, 104500000n), { margin: "-45000.00", marginPercent: "-4.5" });
  assert.deepEqual(margin(0n, 5000n), { margin: "-50.00", marginPercent: null });
});
