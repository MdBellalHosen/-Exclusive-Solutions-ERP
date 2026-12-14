import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PERMISSIONS,
  ROLES,
  can,
  canApproveVoucher,
  isRole,
  permissionsFor,
  requiresTwoFactor,
} from "./permissions.ts";

test("Admin can do everything", () => {
  for (const permission of PERMISSIONS) assert.equal(can(["ADMIN"], permission), true, permission);
});

test("Accountant posts and reconciles but cannot lock periods or manage users", () => {
  assert.equal(can(["ACCOUNTANT"], "documents.post"), true);
  assert.equal(can(["ACCOUNTANT"], "banking.reconcile"), true);
  assert.equal(can(["ACCOUNTANT"], "reports.export"), true);
  assert.equal(can(["ACCOUNTANT"], "periods.lock"), false);
  assert.equal(can(["ACCOUNTANT"], "users.manage"), false);
  assert.equal(can(["ACCOUNTANT"], "vouchers.approveAboveLimit"), false);
});

test("Accounts assistant drafts but cannot post or approve", () => {
  assert.equal(can(["ACCOUNTS_ASSISTANT"], "documents.draft"), true);
  assert.equal(can(["ACCOUNTS_ASSISTANT"], "attachments.upload"), true);
  assert.equal(can(["ACCOUNTS_ASSISTANT"], "documents.post"), false);
  assert.equal(can(["ACCOUNTS_ASSISTANT"], "expenses.approve"), false);
});

test("Project manager sees only own projects and no bank balances", () => {
  assert.equal(can(["PROJECT_MANAGER"], "expenses.submit"), true);
  assert.equal(can(["PROJECT_MANAGER"], "projects.viewOwn"), true);
  assert.equal(can(["PROJECT_MANAGER"], "projects.viewAll"), false);
  assert.equal(can(["PROJECT_MANAGER"], "banking.view"), false);
  assert.equal(can(["PROJECT_MANAGER"], "reports.view"), false);
});

test("Auditor reads and exports but changes nothing", () => {
  const granted = permissionsFor(["AUDITOR"]);
  assert.deepEqual(
    [...granted].sort(),
    ["banking.view", "projects.viewAll", "reports.export", "reports.view"],
  );
});

test("several roles combine, and no role grants nothing", () => {
  assert.equal(can(["AUDITOR", "PROJECT_MANAGER"], "expenses.submit"), true);
  assert.equal(can([], "reports.view"), false);
});

test("2FA is required for Admin and Accountant only", () => {
  assert.equal(requiresTwoFactor(["ADMIN"]), true);
  assert.equal(requiresTwoFactor(["ACCOUNTANT"]), true);
  assert.equal(requiresTwoFactor(["PROJECT_MANAGER", "AUDITOR"]), false);
  assert.equal(requiresTwoFactor([]), false);
});

test("role names are checked", () => {
  for (const role of ROLES) assert.equal(isRole(role), true);
  assert.equal(isRole("SUPERUSER"), false);
});

test("nobody approves their own voucher", () => {
  const result = canApproveVoucher({
    approverId: "u1",
    approverRoles: ["ADMIN"],
    createdById: "u1",
    amount: "1000",
  });
  assert.deepEqual(result, { allowed: false, reason: "You cannot approve a voucher you created." });
});

test("an accountant approves up to the limit; above it needs an Admin", () => {
  const base = { approverId: "acc", createdById: "clerk" } as const;
  assert.deepEqual(
    canApproveVoucher({ ...base, approverRoles: ["ACCOUNTANT"], amount: "50000" }),
    { allowed: true },
  );
  assert.deepEqual(
    canApproveVoucher({ ...base, approverRoles: ["ACCOUNTANT"], amount: "50000.01" }),
    { allowed: false, reason: "Vouchers above ৳50,000.00 need Admin approval." },
  );
  assert.deepEqual(
    canApproveVoucher({ ...base, approverRoles: ["ADMIN"], amount: "250000" }),
    { allowed: true },
  );
});

test("a custom limit is respected, and assistants cannot approve at all", () => {
  assert.equal(
    canApproveVoucher({
      approverId: "acc",
      approverRoles: ["ACCOUNTANT"],
      createdById: "clerk",
      amount: "15000",
      limit: "10000",
    }).allowed,
    false,
  );
  assert.deepEqual(
    canApproveVoucher({
      approverId: "a",
      approverRoles: ["ACCOUNTS_ASSISTANT"],
      createdById: "b",
      amount: "10",
    }),
    { allowed: false, reason: "Your role cannot post vouchers." },
  );
});
