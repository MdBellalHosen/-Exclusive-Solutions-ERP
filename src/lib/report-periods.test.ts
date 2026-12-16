import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, change, previousPeriod } from "./report-periods.ts";

test("whole months compare with the months before them", () => {
  assert.deepEqual(previousPeriod("2026-12-01", "2026-12-31"), { from: "2026-11-01", to: "2026-11-30" });
  assert.deepEqual(previousPeriod("2026-03-01", "2026-03-31"), { from: "2026-02-01", to: "2026-02-28" });
  assert.deepEqual(previousPeriod("2026-10-01", "2026-12-31"), { from: "2026-07-01", to: "2026-09-30" });
  assert.deepEqual(previousPeriod("2026-07-01", "2027-06-30"), { from: "2025-07-01", to: "2026-06-30" });
  assert.deepEqual(previousPeriod("2027-01-01", "2027-01-31"), { from: "2026-12-01", to: "2026-12-31" });
});

test("other ranges compare with the same number of days before", () => {
  assert.deepEqual(previousPeriod("2026-12-10", "2026-12-16"), { from: "2026-12-03", to: "2026-12-09" });
  assert.deepEqual(previousPeriod("2026-12-01", "2026-12-16"), { from: "2026-11-15", to: "2026-11-30" });
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
});

test("changes carry their sign and need a base for a percentage", () => {
  assert.deepEqual(change("120000", "100000"), { amount: "20000.00", percent: "20.0" });
  assert.deepEqual(change("80000", "100000"), { amount: "-20000.00", percent: "-20.0" });
  assert.deepEqual(change("-5000", "-10000"), { amount: "5000.00", percent: "50.0" });
  assert.deepEqual(change("500", "0"), { amount: "500.00", percent: null });
});
