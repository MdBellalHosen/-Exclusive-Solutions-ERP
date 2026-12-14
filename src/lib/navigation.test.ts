import { test } from "node:test";
import assert from "node:assert/strict";
import { NAV_ITEMS, isActive } from "./navigation.ts";

test("every nav link is an absolute path and unique", () => {
  const hrefs = NAV_ITEMS.map((item) => item.href);
  for (const href of hrefs) assert.ok(href.startsWith("/"), href);
  assert.equal(new Set(hrefs).size, hrefs.length);
});

test("dashboard is active only on the home page", () => {
  assert.equal(isActive("/", "/"), true);
  assert.equal(isActive("/vouchers", "/"), false);
});

test("a section stays active on its sub-pages but not on look-alike paths", () => {
  assert.equal(isActive("/settings", "/settings"), true);
  assert.equal(isActive("/settings/accounts", "/settings"), true);
  assert.equal(isActive("/settings-old", "/settings"), false);
});
