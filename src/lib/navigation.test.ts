import { test } from "node:test";
import assert from "node:assert/strict";
import { NAV_ITEMS, isActive, navItemsFor, navSectionsFor } from "./navigation.ts";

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
  assert.ok(labels(["ACCOUNTS_ASSISTANT"]).includes("Inventory"));
  for (const label of ["Accounts", "Inventory"]) assert.ok(!labels(["PROJECT_MANAGER"]).includes(label), label);
});

test("field staff reach expenses but not the employees' advances", () => {
  const labels = (roles: Parameters<typeof navItemsFor>[0]) => navItemsFor(roles).map((item) => item.label);
  assert.ok(labels(["PROJECT_MANAGER"]).includes("Expenses"));
  assert.ok(!labels(["PROJECT_MANAGER"]).includes("Employees"));
  assert.ok(labels(["AUDITOR"]).includes("Expenses"));
  assert.ok(labels(["ACCOUNTS_ASSISTANT"]).includes("Employees"));
  assert.ok(!labels([]).includes("Expenses"));
});

test("the sidebar groups links under headings, dashboard first, empty headings left out", () => {
  for (const item of NAV_ITEMS) if (item.href !== "/") assert.ok(item.group, `${item.label} has a heading`);
  const admin = navSectionsFor(["ADMIN"]);
  assert.deepEqual(admin.map((s) => s.group), [null, "Business", "Sales", "Purchases", "Staff", "Cash and bank", "Books", "Setup"]);
  assert.deepEqual(admin[0].items.map((i) => i.label), ["Dashboard"]);
  assert.deepEqual(admin.flatMap((s) => s.items).length, navItemsFor(["ADMIN"]).length);
  const field = navSectionsFor(["PROJECT_MANAGER"]);
  assert.deepEqual(field.map((s) => s.group), [null, "Business", "Staff", "Setup"]);
});
