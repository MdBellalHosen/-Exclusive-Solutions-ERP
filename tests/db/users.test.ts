import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { verifyPassword } from "better-auth/crypto";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import {
  createUser,
  provisionUser,
  resetPassword,
  setUserActive,
  setUserRoles,
} from "../../src/modules/users/service.ts";
import { createTestCompany, db } from "./helpers.ts";

after(async () => {
  await db.$disconnect();
});

async function rejectsWith(promise: Promise<unknown>, code: LedgerErrorCode, message?: RegExp) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof LedgerError, `expected a LedgerError, got ${String(error)}`);
    assert.equal(error.code, code, error.message);
    if (message) assert.match(error.message, message);
    return true;
  });
}

async function passwordHash(userId: string): Promise<string> {
  const login = await db.authAccount.findFirstOrThrow({ where: { userId, providerId: "credential" } });
  assert.ok(login.password);
  return login.password;
}

async function addSession(userId: string) {
  await db.session.create({
    data: { userId, token: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) },
  });
}

const email = () => `person-${randomUUID()}@test.local`;

describe("users", () => {
  test("an Admin adds a person with a role and a working temporary password", async () => {
    const c = await createTestCompany();
    const { userId, temporaryPassword } = await createUser(
      db,
      { companyId: c.companyId, name: " Rahim ", email: email(), role: "ACCOUNTANT" },
      c.admin,
    );
    assert.equal(temporaryPassword.length, 16);
    assert.equal(await verifyPassword({ hash: await passwordHash(userId), password: temporaryPassword }), true);

    const user = await db.user.findUniqueOrThrow({ where: { id: userId }, include: { roles: true } });
    assert.equal(user.name, "Rahim");
    assert.deepEqual(user.roles.map((r) => r.role), ["ACCOUNTANT"]);
    assert.ok(await db.auditLog.findFirst({ where: { entity: "user", entityId: userId, action: "CREATE" } }));
  });

  test("duplicate emails, bad emails and non-Admins are refused", async () => {
    const c = await createTestCompany();
    const address = email();
    await createUser(db, { companyId: c.companyId, name: "A", email: address, role: "AUDITOR" }, c.admin);
    await rejectsWith(
      createUser(db, { companyId: c.companyId, name: "B", email: address.toUpperCase(), role: "AUDITOR" }, c.admin),
      "INVALID_INPUT",
      /already exists/,
    );
    await rejectsWith(
      createUser(db, { companyId: c.companyId, name: "C", email: "not-an-email", role: "AUDITOR" }, c.admin),
      "INVALID_INPUT",
    );
    await rejectsWith(
      createUser(db, { companyId: c.companyId, name: "D", email: email(), role: "AUDITOR" }, c.accountant),
      "NOT_ALLOWED",
    );
  });

  test("roles are replaced, but never emptied, never your own Admin role, never the last Admin", async () => {
    const c = await createTestCompany();
    await setUserRoles(db, c.assistant.id, c.companyId, ["ACCOUNTANT", "AUDITOR"], c.admin);
    const roles = await db.userRole.findMany({ where: { userId: c.assistant.id, companyId: c.companyId } });
    assert.deepEqual(roles.map((r) => r.role).sort(), ["ACCOUNTANT", "AUDITOR"]);

    await rejectsWith(setUserRoles(db, c.assistant.id, c.companyId, [], c.admin), "INVALID_INPUT", /deactivate/);
    await rejectsWith(setUserRoles(db, c.admin.id, c.companyId, ["ACCOUNTANT"], c.admin), "INVALID_INPUT", /your own/);

    // Two Admins: one can take the other's Admin role away, but not the last one.
    await setUserRoles(db, c.secondAdmin.id, c.companyId, ["ACCOUNTANT"], c.admin);
    await setUserRoles(db, c.secondAdmin.id, c.companyId, ["ADMIN"], c.admin);
    await setUserActive(db, c.secondAdmin.id, c.companyId, false, c.admin);
    const onlyAdmin = c.admin.id;
    const helper = await createUser(db, { companyId: c.companyId, name: "Helper", email: email(), role: "ADMIN" }, c.admin);
    await setUserActive(db, helper.userId, c.companyId, false, c.admin);
    await rejectsWith(
      setUserRoles(db, onlyAdmin, c.companyId, ["AUDITOR"], { id: helper.userId, roles: ["ADMIN"] }),
      "INVALID_INPUT",
      /at least one active Admin/,
    );
  });

  test("deactivating signs the person out; you cannot deactivate yourself", async () => {
    const c = await createTestCompany();
    await addSession(c.accountant.id);
    await setUserActive(db, c.accountant.id, c.companyId, false, c.admin);

    const user = await db.user.findUniqueOrThrow({ where: { id: c.accountant.id } });
    assert.equal(user.active, false);
    assert.equal(await db.session.count({ where: { userId: c.accountant.id } }), 0);

    await rejectsWith(setUserActive(db, c.admin.id, c.companyId, false, c.admin), "INVALID_INPUT", /yourself/);
    await setUserActive(db, c.accountant.id, c.companyId, true, c.admin);
  });

  test("a password reset gives a new password and signs the person out", async () => {
    const c = await createTestCompany();
    const created = await createUser(
      db,
      { companyId: c.companyId, name: "Karim", email: email(), role: "ACCOUNTS_ASSISTANT" },
      c.admin,
    );
    await addSession(created.userId);

    const { temporaryPassword } = await resetPassword(db, created.userId, c.companyId, c.admin);
    assert.notEqual(temporaryPassword, created.temporaryPassword);
    const hash = await passwordHash(created.userId);
    assert.equal(await verifyPassword({ hash, password: temporaryPassword }), true);
    assert.equal(await verifyPassword({ hash, password: created.temporaryPassword }), false);
    assert.equal(await db.session.count({ where: { userId: created.userId } }), 0);

    await rejectsWith(resetPassword(db, created.userId, c.companyId, c.accountant), "NOT_ALLOWED");
  });

  test("the setup script's provisionUser creates or updates a user without a permission check", async () => {
    const c = await createTestCompany();
    const address = email();
    const first = await provisionUser(db, {
      companyId: c.companyId,
      email: address,
      name: "First Admin",
      role: "ADMIN",
      password: "first-password-1",
    });
    assert.equal(first.created, true);
    assert.equal(first.generated, false);

    const again = await provisionUser(db, { companyId: c.companyId, email: address, name: "First Admin", role: "AUDITOR" });
    assert.equal(again.created, false);
    assert.equal(again.generated, true);
    const roles = await db.userRole.findMany({ where: { userId: first.user.id } });
    assert.deepEqual(roles.map((r) => r.role).sort(), ["ADMIN", "AUDITOR"]);

    await rejectsWith(
      provisionUser(db, { companyId: c.companyId, email: email(), name: "X", role: "ADMIN", password: "short" }),
      "INVALID_INPUT",
      /at least 10/,
    );
  });
});
