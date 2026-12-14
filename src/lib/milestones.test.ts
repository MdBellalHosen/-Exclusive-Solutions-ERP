import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { formatPercent, milestoneAmounts, parsePercent, retentionReleaseDate } from "./milestones.ts";

describe("milestones", () => {
  test("percents are kept as hundredths", () => {
    assert.equal(parsePercent("30"), 3000n);
    assert.equal(parsePercent("12.5"), 1250n);
    assert.equal(parsePercent("0.01"), 1n);
    assert.throws(() => parsePercent("0"), /more than 0%/);
    assert.throws(() => parsePercent("100.01"), /more than 100%/);
    assert.throws(() => parsePercent("abc"), /not a number/);
    assert.equal(formatPercent(3000n), "30");
    assert.equal(formatPercent(1250n), "12.5");
    assert.equal(formatPercent(333n), "3.33");
  });

  test("a contract split 30/50/15/5", () => {
    assert.deepEqual(
      milestoneAmounts("12500000", [{ percent: "30" }, { percent: "50" }, { percent: "15" }, { percent: "5" }]),
      ["3750000.00", "6250000.00", "1875000.00", "625000.00"],
    );
  });

  test("the last open milestone takes the rounding difference when the split is 100%", () => {
    const amounts = milestoneAmounts("100000.01", [{ percent: "33.33" }, { percent: "33.33" }, { percent: "33.34" }]);
    assert.deepEqual(amounts, ["33330.00", "33330.00", "33340.01"]);
    // An invoiced last milestone keeps its amount; the one before it absorbs the difference.
    assert.deepEqual(
      milestoneAmounts("100000", [{ percent: "50" }, { percent: "25" }, { percent: "25", invoicedAmount: "24000" }]),
      ["50000.00", "26000.00", "24000.00"],
    );
  });

  test("a split under 100% is left as it is; over 100% is refused", () => {
    assert.deepEqual(milestoneAmounts("1000", [{ percent: "33.33" }]), ["333.30"]);
    assert.throws(() => milestoneAmounts("1000", [{ percent: "60" }, { percent: "50" }]), /add up to 110%/);
  });
});

describe("retention release date", () => {
  test("is the commissioning date plus the defect liability period", () => {
    assert.equal(retentionReleaseDate("2026-03-15", 12), "2027-03-15");
    assert.equal(retentionReleaseDate("2026-08-31", 6), "2027-02-28");
    assert.equal(retentionReleaseDate("2027-08-31", 6), "2028-02-29");
    assert.equal(retentionReleaseDate("2026-03-15", 0), "2026-03-15");
    assert.equal(retentionReleaseDate(null, 12), null);
    assert.equal(retentionReleaseDate("2026-03-15", null), null);
  });
});
