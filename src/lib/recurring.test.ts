import { test } from "node:test";
import assert from "node:assert/strict";
import { dayInMonth, firstOnOrAfter, nextMonth } from "./recurring.ts";

test("day 31 falls on the last day of shorter months", () => {
  assert.equal(dayInMonth(2027, 2, 31), "2027-02-28");
  assert.equal(dayInMonth(2028, 2, 30), "2028-02-29");
  assert.equal(dayInMonth(2026, 4, 31), "2026-04-30");
  assert.equal(nextMonth("2027-01-31", 31), "2027-02-28");
  assert.equal(nextMonth("2027-02-28", 31), "2027-03-31");
  assert.equal(nextMonth("2026-12-05", 5), "2027-01-05");
});

test("the first run is on or after the start date", () => {
  assert.equal(firstOnOrAfter("2026-12-01", 5), "2026-12-05");
  assert.equal(firstOnOrAfter("2026-12-05", 5), "2026-12-05");
  assert.equal(firstOnOrAfter("2026-12-06", 5), "2027-01-05");
  assert.equal(firstOnOrAfter("2026-12-31", 31), "2026-12-31");
});
