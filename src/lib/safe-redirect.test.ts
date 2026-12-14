import { test } from "node:test";
import assert from "node:assert/strict";
import { safeNextPath } from "./safe-redirect.ts";

test("same-site paths are kept", () => {
  assert.equal(safeNextPath("/vouchers"), "/vouchers");
  assert.equal(safeNextPath("/reports?month=2026-12"), "/reports?month=2026-12");
});

test("missing values and other sites fall back to the dashboard", () => {
  assert.equal(safeNextPath(null), "/");
  assert.equal(safeNextPath(""), "/");
  assert.equal(safeNextPath("https://evil.example"), "/");
  assert.equal(safeNextPath("//evil.example"), "/");
  assert.equal(safeNextPath("/\\evil.example"), "/");
});

test("never loops back to the login pages", () => {
  assert.equal(safeNextPath("/login"), "/");
  assert.equal(safeNextPath("/login/two-factor"), "/");
});
