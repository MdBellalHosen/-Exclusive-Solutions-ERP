import { test } from "node:test";
import assert from "node:assert/strict";
import { NAV_ITEMS, isActive, navItemsFor } from "./navigation.ts";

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

test("people see only the links their role can open", () => {
  const labels = (roles: Parameters<typeof navItemsFor>[0]) => navItemsFor(roles).map((item) => item.label);
  assert.ok(labels(["ADMIN"]).includes("Users & roles"));
  assert.ok(!labels(["ACCOUNTANT"]).includes("Users & roles"));
  assert.ok(labels(["AUDITOR"]).includes("Vouchers"));
  assert.ok(!labels(["PROJECT_MANAGER"]).includes("Vouchers"));
  assert.ok(labels([]).includes("Security"));
  assert.ok(labels(["PROJECT_MANAGER"]).includes("Projects"));
  assert.ok(!labels([]).includes("Projects"));
});

test("field staff reach expenses but not the employees' advances", () => {
  const labels = (roles: Parameters<typeof navItemsFor>[0]) => navItemsFor(roles).map((item) => item.label);
  assert.ok(labels(["PROJECT_MANAGER"]).includes("Expenses"));
  assert.ok(!labels(["PROJECT_MANAGER"]).includes("Employees"));
  assert.ok(labels(["AUDITOR"]).includes("Expenses"));
  assert.ok(labels(["ACCOUNTS_ASSISTANT"]).includes("Employees"));
  assert.ok(!labels([]).includes("Expenses"));
});
