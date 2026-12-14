import { test } from "node:test";
import assert from "node:assert/strict";
import { formatDate, fromDbDate, toDbDate } from "./dates.ts";

test("business dates round-trip through DATE columns without shifting a day", () => {
  const stored = toDbDate("2026-07-01");
  assert.equal(stored.toISOString(), "2026-07-01T00:00:00.000Z");
  assert.equal(fromDbDate(stored), "2026-07-01");
});

test("only ISO dates are accepted", () => {
  assert.throws(() => toDbDate("01/07/2026"), TypeError);
});

test("screens show DD/MM/YYYY", () => {
  assert.equal(formatDate("2026-12-14"), "14/12/2026");
});
