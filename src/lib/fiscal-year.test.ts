import { test } from "node:test";
import assert from "node:assert/strict";
import { fiscalPeriods, fiscalYearFor, toBusinessDate } from "./fiscal-year.ts";

test("July to December falls in the fiscal year starting that year", () => {
  assert.deepEqual(fiscalYearFor("2026-12-14"), {
    startYear: 2026,
    label: "2026-27",
    code: "2627",
    startDate: "2026-07-01",
    endDate: "2027-06-30",
  });
  assert.equal(fiscalYearFor("2026-07-01").label, "2026-27");
});

test("January to June falls in the fiscal year that started the year before", () => {
  assert.equal(fiscalYearFor("2027-06-30").label, "2026-27");
  assert.equal(fiscalYearFor("2027-01-01").code, "2627");
  assert.equal(fiscalYearFor("2026-06-30").label, "2025-26");
});

test("a calendar-year company gets a calendar fiscal year", () => {
  const fy = fiscalYearFor("2026-03-15", 1);
  assert.equal(fy.label, "2026");
  assert.equal(fy.startDate, "2026-01-01");
  assert.equal(fy.endDate, "2026-12-31");
});

test("invalid dates are rejected", () => {
  assert.throws(() => fiscalYearFor("14/12/2026"), TypeError);
  assert.throws(() => fiscalYearFor("2026-02-30"), RangeError);
  assert.throws(() => fiscalYearFor("2026-12-14", 13), RangeError);
});

test("a fiscal year has twelve months from July to June", () => {
  const periods = fiscalPeriods(fiscalYearFor("2026-12-14"));
  assert.equal(periods.length, 12);
  assert.deepEqual(periods.at(0), {
    index: 1,
    label: "Jul 2026",
    startDate: "2026-07-01",
    endDate: "2026-07-31",
  });
  assert.equal(periods.at(7)?.endDate, "2027-02-28");
  assert.equal(periods.at(11)?.label, "Jun 2027");
  assert.equal(periods.at(11)?.endDate, "2027-06-30");
});

test("leap-year February ends on the 29th", () => {
  const periods = fiscalPeriods(fiscalYearFor("2027-08-01"));
  assert.equal(periods.at(7)?.endDate, "2028-02-29");
});

test("business dates use Dhaka time, not UTC", () => {
  // 19:00 UTC on 30 June is already 1 July in Dhaka (UTC+6).
  const instant = new Date("2026-06-30T19:00:00Z");
  assert.equal(toBusinessDate(instant), "2026-07-01");
  assert.equal(fiscalYearFor(toBusinessDate(instant)).label, "2026-27");
});
