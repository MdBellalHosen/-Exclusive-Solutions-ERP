import { test } from "node:test";
import assert from "node:assert/strict";
import { dayInMonth, daysBetween, firstOnOrAfter, monthsAhead, nextMonth, servicePeriod } from "./recurring.ts";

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

test("contracts billed every few months", () => {
  assert.equal(monthsAhead("2026-12-01", 3, 1), "2027-03-01");
  assert.equal(monthsAhead("2026-11-30", 3, 31), "2027-02-28");
  assert.equal(monthsAhead("2026-07-10", 12, 10), "2027-07-10");
  assert.equal(monthsAhead("2026-12-15", 0, 15), "2026-12-15");
  assert.equal(servicePeriod("2026-12-01", 1), "December 2026");
  assert.equal(servicePeriod("2026-12-01", 3), "December 2026 to February 2027");
  assert.equal(servicePeriod("2027-07-01", 12), "July 2027 to June 2028");
  assert.equal(daysBetween("2026-12-01", "2026-12-31"), 30);
  assert.equal(daysBetween("2027-02-20", "2027-03-07"), 15);
});
