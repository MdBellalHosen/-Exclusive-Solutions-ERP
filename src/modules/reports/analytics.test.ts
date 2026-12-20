import { test } from "node:test";
import assert from "node:assert/strict";
import { bucketStarts } from "./analytics.ts";

test("days, weeks and months cover the whole period without gaps", () => {
  assert.deepEqual(bucketStarts("2026-12-18", "2026-12-20", "day"), ["2026-12-18", "2026-12-19", "2026-12-20"]);
  assert.deepEqual(bucketStarts("2026-12-01", "2026-12-20", "week"), ["2026-12-01", "2026-12-07", "2026-12-14"]);
  assert.deepEqual(bucketStarts("2026-11-15", "2027-01-10", "month"), ["2026-11-15", "2026-12-01", "2027-01-01"]);
  assert.deepEqual(bucketStarts("2026-12-20", "2026-12-20", "day"), ["2026-12-20"]);
});
