import { test } from "node:test";
import assert from "node:assert/strict";
import { ageAmounts, agingBucket, daysBetween } from "./aging.ts";

test("days between dates, across months and years", () => {
  assert.equal(daysBetween("2026-12-01", "2026-12-31"), 30);
  assert.equal(daysBetween("2026-11-30", "2027-03-01"), 91);
  assert.equal(daysBetween("2026-12-14", "2026-12-10"), -4);
});

test("bucket edges: 30, 31, 60, 61, 90, 91 days", () => {
  const asOf = "2026-12-31";
  assert.equal(agingBucket("2026-12-01", asOf), "d0_30");
  assert.equal(agingBucket("2026-11-30", asOf), "d31_60");
  assert.equal(agingBucket("2026-11-01", asOf), "d31_60");
  assert.equal(agingBucket("2026-10-31", asOf), "d61_90");
  assert.equal(agingBucket("2026-10-02", asOf), "d61_90");
  assert.equal(agingBucket("2026-10-01", asOf), "d90_plus");
  assert.equal(agingBucket("2027-01-05", asOf), "d0_30");
});

test("amounts add up per bucket and in total", () => {
  assert.deepEqual(
    ageAmounts(
      [
        { date: "2026-12-20", amount: "57500" },
        { date: "2026-12-05", amount: "1000.50" },
        { date: "2026-09-01", amount: "115000" },
      ],
      "2026-12-31",
    ),
    { d0_30: "58500.50", d31_60: "0.00", d61_90: "0.00", d90_plus: "115000.00", total: "173500.50" },
  );
});
