import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { listAttachments } from "../../src/modules/expenses/attachments.ts";
import { decideClaim, listClaims, PAID_BY_EMPLOYEE, submitClaim, type ClaimInput } from "../../src/modules/expenses/claims.ts";
import { createEmployee, employeeStatement, listEmployees, moveAdvance, updateEmployee } from "../../src/modules/expenses/employees.ts";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import type { Actor } from "../../src/modules/ledger/types.ts";
import { createProject } from "../../src/modules/projects/projects.ts";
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

const PHOTO = { name: "memo.jpg", type: "image/jpeg", bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]) };

async function setup() {
  const c = await createTestCompany();
  const login = async (role: "PROJECT_MANAGER" | "ACCOUNTS_ASSISTANT", name: string): Promise<Actor> => {
    const user = await db.user.create({
      data: { name, email: `${randomUUID()}@test.local`, roles: { create: { companyId: c.companyId, role } } },
    });
    return { id: user.id, roles: [role] };
  };
  const manager = await login("PROJECT_MANAGER", "Rafiq (PM)");
  const engineer = await login("PROJECT_MANAGER", "Sumon (site engineer)");
  const { id: projectId } = await createProject(
    db,
    { companyId: c.companyId, code: "PRJ-7", name: "Savar 250 kW rooftop", type: "ROOFTOP", status: "RUNNING", contractValue: "12000000", managerId: manager.id },
    c.accountant,
  );
  const { id: sumonId } = await createEmployee(db, { companyId: c.companyId, name: "Sumon Mia", phone: "01711-000000", userId: engineer.id }, c.accountant);
  const { id: rafiqId } = await createEmployee(db, { companyId: c.companyId, name: "Rafiq Hasan", userId: manager.id }, c.accountant);
  const claim = (overrides: Partial<ClaimInput> = {}): ClaimInput => ({
    companyId: c.companyId,
    date: "2026-12-12",
    amount: "1850",
    expenseAccountId: c.account("5500"),
    projectId,
    description: "CNG and van to Savar site",
    paidFrom: PAID_BY_EMPLOYEE,
    ...overrides,
  });
  return { ...c, manager, engineer, projectId, sumonId, rafiqId, claim };
}

const advanceOf = async (companyId: string, employeeId: string) =>
  (await listEmployees(db, companyId)).find((e) => e.id === employeeId)?.advance;

describe("employees and advances", () => {
  test("petty cash given and returned moves the employee's advance balance", async () => {
    const c = await setup();
    const given = await moveAdvance(
      db,
      { companyId: c.companyId, employeeId: c.sumonId, date: "2026-12-01", amount: "5000", accountId: c.account("1110"), direction: "GIVE" },
      c.accountant,
    );
    assert.equal(given.status, "POSTED");
    await moveAdvance(
      db,
      { companyId: c.companyId, employeeId: c.sumonId, date: "2026-12-05", amount: "700", accountId: c.account("1110"), direction: "RETURN" },
      c.accountant,
    );
    assert.equal(await advanceOf(c.companyId, c.sumonId), "4300.00");
    const statement = await employeeStatement(db, c.companyId, c.sumonId, "2026-07-01", "2026-12-31");
    assert.deepEqual(statement.lines.map((l) => [l.debit, l.credit, l.balance]), [
      ["5000.00", "0.00", "5000.00"],
      ["0.00", "700.00", "4300.00"],
    ]);
  });

  test("an assistant's advance waits for posting, and a large one waits for an Admin", async () => {
    const c = await setup();
    const byAssistant = await moveAdvance(
      db,
      { companyId: c.companyId, employeeId: c.sumonId, date: "2026-12-01", amount: "2000", accountId: c.account("1110"), direction: "GIVE" },
      c.assistant,
    );
    assert.equal(byAssistant.status, "SUBMITTED");
    const large = await moveAdvance(
      db,
      { companyId: c.companyId, employeeId: c.sumonId, date: "2026-12-01", amount: "80000", accountId: c.account("1130"), direction: "GIVE" },
      c.accountant,
    );
    assert.equal(large.status, "SUBMITTED");
    assert.equal(await advanceOf(c.companyId, c.sumonId), "0.00");
  });

  test("one login links to one employee, and auditors cannot add employees", async () => {
    const c = await setup();
    await rejectsWith(
      createEmployee(db, { companyId: c.companyId, name: "Another", userId: c.engineer.id }, c.accountant),
      "INVALID_INPUT",
      /already linked to Sumon Mia/,
    );
    await rejectsWith(createEmployee(db, { companyId: c.companyId, name: "Kamal" }, c.auditor), "NOT_ALLOWED");
    await updateEmployee(db, c.sumonId, { companyId: c.companyId, name: "Sumon Mia", userId: c.engineer.id, active: false }, c.accountant);
    assert.equal((await db.party.findUniqueOrThrow({ where: { id: c.sumonId } })).active, false);
  });
});

describe("expense claims", () => {
  test("a site expense goes PM → accounts, then posts against the employee's advance", async () => {
    const c = await setup();
    await moveAdvance(
      db,
      { companyId: c.companyId, employeeId: c.sumonId, date: "2026-12-01", amount: "5000", accountId: c.account("1110"), direction: "GIVE" },
      c.accountant,
    );
    const { id } = await submitClaim(db, c.claim(), c.engineer, PHOTO);
    const claim = await db.expenseClaim.findUniqueOrThrow({ where: { id } });
    assert.deepEqual([claim.status, claim.employeeId, claim.paidFromAccountId], ["SUBMITTED", c.sumonId, null]);
    const files = await listAttachments(db, c.companyId, "expense_claim", id);
    assert.deepEqual(files.map((f) => [f.fileName, f.mimeType, f.sizeBytes]), [["memo.jpg", "image/jpeg", 7]]);

    // The accounts team cannot skip the project manager.
    await rejectsWith(decideClaim(db, id, c.companyId, { approve: true }, c.accountant), "NOT_ALLOWED", /manager reviews/);
    assert.deepEqual((await listClaims(db, c.companyId, "review", c.manager)).map((x) => x.id), [id]);
    assert.deepEqual((await listClaims(db, c.companyId, "review", c.accountant)).map((x) => x.id), []);

    const first = await decideClaim(db, id, c.companyId, { approve: true }, c.manager);
    assert.equal(first.status, "SUBMITTED");
    assert.deepEqual((await listClaims(db, c.companyId, "review", c.accountant)).map((x) => x.id), [id]);

    const second = await decideClaim(db, id, c.companyId, { approve: true }, c.accountant);
    assert.equal(second.status, "PAID");
    assert.match(second.voucherNumber ?? "", /^JV-2627-/);

    const posted = await db.expenseClaim.findUniqueOrThrow({ where: { id }, include: { voucher: { include: { entries: true } } } });
    const entries = posted.voucher!.entries.map((e) => [e.accountId, e.debit.toString(), e.credit.toString(), e.projectId, e.partyId]);
    assert.deepEqual(
      entries.sort(),
      [
        [c.account("5500"), "1850", "0", c.projectId, c.sumonId],
        [c.account("1230"), "0", "1850", null, c.sumonId],
      ].sort(),
    );
    assert.equal(await advanceOf(c.companyId, c.sumonId), "3150.00");
  });

  test("spending their own money leaves the company owing the employee", async () => {
    const c = await setup();
    const { id } = await submitClaim(db, c.claim({ amount: "650", projectId: null, expenseAccountId: c.account("6500"), description: "Rickshaw to bank" }), c.engineer);
    const result = await decideClaim(db, id, c.companyId, { approve: true }, c.accountant);
    assert.equal(result.status, "PAID");
    assert.equal(await advanceOf(c.companyId, c.sumonId), "-650.00");
    // Paying them back is giving money against the advance account.
    await moveAdvance(
      db,
      { companyId: c.companyId, employeeId: c.sumonId, date: "2026-12-13", amount: "650", accountId: c.account("1140"), direction: "GIVE" },
      c.accountant,
    );
    assert.equal(await advanceOf(c.companyId, c.sumonId), "0.00");
  });

  test("nobody approves their own claim; a manager's own claim goes straight to accounts", async () => {
    const c = await setup();
    const { id } = await submitClaim(db, c.claim({ amount: "1200", description: "Lunch for installation crew" }), c.manager);
    await rejectsWith(decideClaim(db, id, c.companyId, { approve: true }, c.manager), "NOT_ALLOWED", /your own/);
    const result = await decideClaim(db, id, c.companyId, { approve: true }, c.accountant);
    assert.equal(result.status, "PAID");
    const claim = await db.expenseClaim.findUniqueOrThrow({ where: { id } });
    assert.equal(claim.employeeId, c.rafiqId);
  });

  test("a claim above the limit needs an Admin after the accounts team", async () => {
    const c = await setup();
    const { id } = await submitClaim(
      db,
      c.claim({ amount: "62000", expenseAccountId: c.account("5300"), description: "Crane hire for panel lifting", paidFrom: c.account("1130") }),
      c.assistant,
    );
    await decideClaim(db, id, c.companyId, { approve: true }, c.manager);
    const accounts = await decideClaim(db, id, c.companyId, { approve: true }, c.accountant);
    assert.equal(accounts.status, "APPROVED");
    await rejectsWith(decideClaim(db, id, c.companyId, { approve: true }, c.accountant), "NOT_ALLOWED", /Admin/);
    const admin = await decideClaim(db, id, c.companyId, { approve: true }, c.admin);
    assert.equal(admin.status, "PAID");
    assert.match(admin.voucherNumber ?? "", /^PV-2627-/);
    const lines = await db.ledgerEntry.findMany({ where: { voucher: { expenseClaim: { id } } } });
    assert.deepEqual(
      lines.map((l) => [l.accountId, l.debit.toString(), l.credit.toString()]).sort(),
      [
        [c.account("5300"), "62000", "0"],
        [c.account("1130"), "0", "62000"],
      ].sort(),
    );
  });

  test("a rejected claim needs a reason and posts nothing", async () => {
    const c = await setup();
    const { id } = await submitClaim(db, c.claim(), c.engineer);
    await rejectsWith(decideClaim(db, id, c.companyId, { approve: false, reason: " " }, c.manager), "INVALID_INPUT", /why/);
    const result = await decideClaim(db, id, c.companyId, { approve: false, reason: "Not for this project" }, c.manager);
    assert.equal(result.status, "REJECTED");
    const claim = await db.expenseClaim.findUniqueOrThrow({ where: { id } });
    assert.deepEqual([claim.rejectionReason, claim.voucherId], ["Not for this project", null]);
    await rejectsWith(decideClaim(db, id, c.companyId, { approve: true }, c.accountant), "NOT_ALLOWED", /not waiting/);
  });

  test("field staff claim only for themselves, not on closed projects, and the company-paid option is for accounts", async () => {
    const c = await setup();
    const { id: closedProject } = await createProject(
      db,
      { companyId: c.companyId, code: "PRJ-8", name: "Gazipur ground mount", type: "ON_GRID", status: "RUNNING", contractValue: "5000000" },
      c.accountant,
    );
    await db.project.update({ where: { id: closedProject }, data: { status: "CLOSED" } });
    await rejectsWith(submitClaim(db, c.claim({ projectId: closedProject }), c.engineer), "INVALID_INPUT", /PRJ-8 is closed/);
    await rejectsWith(submitClaim(db, c.claim({ employeeId: c.rafiqId, projectId: null }), c.engineer), "NOT_ALLOWED", /yourself/);
    await rejectsWith(submitClaim(db, c.claim({ projectId: null, paidFrom: c.account("1110") }), c.engineer), "NOT_ALLOWED", /accounts team/);
    await rejectsWith(submitClaim(db, c.claim({ expenseAccountId: c.account("1110") }), c.manager), "INVALID_ACCOUNT");
    await rejectsWith(submitClaim(db, c.claim({ amount: "0" }), c.manager), "INVALID_INPUT");
    await rejectsWith(
      submitClaim(db, c.claim(), c.manager, { name: "x.exe", type: "application/x-msdownload", bytes: new Uint8Array([1]) }),
      "INVALID_INPUT",
      /photo/,
    );
    // An unlinked login cannot claim against an employee's advance.
    const stranger = await db.user.create({
      data: { name: "New PM", email: `${randomUUID()}@test.local`, roles: { create: { companyId: c.companyId, role: "PROJECT_MANAGER" } } },
    });
    await rejectsWith(submitClaim(db, c.claim({ projectId: null }), { id: stranger.id, roles: ["PROJECT_MANAGER"] }), "INVALID_INPUT", /not linked/);
    // Accounts staff enter claims for any employee.
    const { id } = await submitClaim(db, c.claim({ employeeId: c.sumonId }), c.assistant);
    assert.equal((await db.expenseClaim.findUniqueOrThrow({ where: { id } })).employeeId, c.sumonId);
  });
});
