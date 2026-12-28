import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PERMISSIONS,
  ROLES,
  can,
  canPostVoucher,
  canViewVouchers,
  isRole,
  needsAdminApproval,
  permissionsFor,
  projectAccess,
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
    ["audit.view", "banking.view", "projects.viewAll", "reports.export", "reports.view"],
  );
});

test("several roles combine, and no role grants nothing", () => {
  assert.equal(can(["AUDITOR", "PROJECT_MANAGER"], "expenses.submit"), true);
  assert.equal(can([], "reports.view"), false);
});

/** Runs `check` with REQUIRE_TWO_FACTOR set to `value` (undefined removes it), then puts it back. */
function withTwoFactorSetting(value: string | undefined, check: () => void) {
  const before = process.env.REQUIRE_TWO_FACTOR;
  const set = (next: string | undefined) => {
    if (next === undefined) delete process.env.REQUIRE_TWO_FACTOR;
    else process.env.REQUIRE_TWO_FACTOR = next;
  };
  try {
    set(value);
    check();
  } finally {
    set(before);
  }
}

test("REQUIRE_TWO_FACTOR=true requires 2FA for Admin and Accountant only", () => {
  withTwoFactorSetting("true", () => {
    assert.equal(requiresTwoFactor(["ADMIN"]), true);
    assert.equal(requiresTwoFactor(["ACCOUNTANT"]), true);
    assert.equal(requiresTwoFactor(["PROJECT_MANAGER", "AUDITOR"]), false);
    assert.equal(requiresTwoFactor([]), false);
  });
});

test("the 2FA rule is off when set to false, and by default while the team is testing", () => {
  for (const value of ["false", "", undefined]) {
    withTwoFactorSetting(value, () => assert.equal(requiresTwoFactor(["ADMIN"]), false));
  }
});

test("role names are checked", () => {
  for (const role of ROLES) assert.equal(isRole(role), true);
  assert.equal(isRole("SUPERUSER"), false);
});

test("only payment vouchers above the limit need approval", () => {
  assert.equal(needsAdminApproval("PAYMENT", "50000"), false);
  assert.equal(needsAdminApproval("PAYMENT", "50000.01"), true);
  assert.equal(needsAdminApproval("JOURNAL", "900000"), false);
  assert.equal(needsAdminApproval("PAYMENT", "15000", "10000"), true);
});

test("an accountant posts their own vouchers up to the limit", () => {
  assert.deepEqual(
    canPostVoucher({
      actorId: "acc",
      actorRoles: ["ACCOUNTANT"],
      createdById: "acc",
      voucherType: "PAYMENT",
      amount: "50000",
    }),
    { allowed: true, needsApproval: false },
  );
  assert.deepEqual(
    canPostVoucher({
      actorId: "acc",
      actorRoles: ["ACCOUNTANT"],
      createdById: "acc",
      voucherType: "JOURNAL",
      amount: "750000",
    }),
    { allowed: true, needsApproval: false },
  );
});

test("a large payment needs an Admin, who may be the one who created it", () => {
  const base = { voucherType: "PAYMENT", amount: "250000", createdById: "admin1" } as const;
  assert.deepEqual(canPostVoucher({ ...base, actorId: "acc", actorRoles: ["ACCOUNTANT"] }), {
    allowed: false,
    reason: "Payment vouchers above ৳50,000.00 need an Admin's approval.",
  });
  assert.deepEqual(canPostVoucher({ ...base, actorId: "admin1", actorRoles: ["ADMIN"] }), {
    allowed: true,
    needsApproval: true,
  });
  assert.deepEqual(canPostVoucher({ ...base, actorId: "admin2", actorRoles: ["ADMIN"] }), {
    allowed: true,
    needsApproval: true,
  });
});

test("assistants and auditors cannot post", () => {
  for (const role of ["ACCOUNTS_ASSISTANT", "AUDITOR", "PROJECT_MANAGER"] as const) {
    assert.deepEqual(
      canPostVoucher({
        actorId: "a",
        actorRoles: [role],
        createdById: "b",
        voucherType: "JOURNAL",
        amount: "10",
      }),
      { allowed: false, reason: "Your role cannot post vouchers." },
    );
  }
});

test("vouchers are visible to people who enter them or review the books", () => {
  assert.equal(canViewVouchers(["ACCOUNTS_ASSISTANT"]), true);
  assert.equal(canViewVouchers(["AUDITOR"]), true);
  assert.equal(canViewVouchers(["PROJECT_MANAGER"]), false);
});

test("project managers open only their own projects", () => {
  assert.equal(projectAccess(["ACCOUNTANT"]), "all");
  assert.equal(projectAccess(["ACCOUNTS_ASSISTANT"]), "all");
  assert.equal(projectAccess(["AUDITOR"]), "all");
  assert.equal(projectAccess(["PROJECT_MANAGER"]), "own");
  assert.equal(projectAccess(["PROJECT_MANAGER", "ACCOUNTANT"]), "all");
  assert.equal(projectAccess([]), "none");
});
