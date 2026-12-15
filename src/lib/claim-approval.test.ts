import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { canDecideClaim, claimStep, type ClaimState } from "./claim-approval.ts";

const base: ClaimState = { status: "SUBMITTED", amount: "2500", submittedById: "u-site", projectManagerId: "u-pm", managerApproved: false };
const pm = { id: "u-pm", roles: ["PROJECT_MANAGER"] as const };
const accountant = { id: "u-acc", roles: ["ACCOUNTANT"] as const };
const admin = { id: "u-admin", roles: ["ADMIN"] as const };

describe("expense claim approval", () => {
  test("project manager, then accounts, then an Admin above the limit", () => {
    assert.equal(claimStep(base), "MANAGER");
    assert.deepEqual(canDecideClaim(base, accountant), { allowed: false, reason: "The project's manager reviews this claim first." });
    assert.deepEqual(canDecideClaim(base, pm), { allowed: true, step: "MANAGER", posts: false });

    const reviewed = { ...base, managerApproved: true };
    assert.deepEqual(canDecideClaim(reviewed, accountant), { allowed: true, step: "ACCOUNTS", posts: true });
    assert.deepEqual(canDecideClaim({ ...reviewed, amount: "60000" }, accountant), { allowed: true, step: "ACCOUNTS", posts: false });
    assert.deepEqual(canDecideClaim({ ...reviewed, amount: "60000", status: "APPROVED" }, accountant), {
      allowed: false,
      reason: "Claims above the approval limit need an Admin.",
    });
    assert.deepEqual(canDecideClaim({ ...reviewed, amount: "60000", status: "APPROVED" }, admin), { allowed: true, step: "ADMIN", posts: true });
  });

  test("no manager step without a project manager, or when the manager claims", () => {
    assert.equal(claimStep({ ...base, projectManagerId: null }), "ACCOUNTS");
    assert.equal(claimStep({ ...base, submittedById: "u-pm" }), "ACCOUNTS");
  });

  test("nobody approves their own claim; an Admin can stand in for the manager", () => {
    assert.deepEqual(canDecideClaim({ ...base, submittedById: "u-acc", managerApproved: true }, accountant), {
      allowed: false,
      reason: "You cannot approve your own claim.",
    });
    assert.deepEqual(canDecideClaim(base, admin), { allowed: true, step: "MANAGER", posts: false });
    assert.deepEqual(canDecideClaim({ ...base, status: "PAID" }, admin), { allowed: false, reason: "This claim is not waiting for approval." });
  });
});
