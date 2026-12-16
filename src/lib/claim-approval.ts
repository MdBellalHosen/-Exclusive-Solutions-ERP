/**
 * Who approves an expense claim next (PRD EXP-3): the project's manager first, for a claim on a
 * project they manage; then the accounts team; then an Admin when the claim is above the limit.
 * Nobody approves their own claim.
 */
import { toPaisa, type AmountInput } from "./money.ts";
import { can, DEFAULT_APPROVAL_LIMIT, type RoleName } from "./permissions.ts";

export type ClaimStep = "MANAGER" | "ACCOUNTS" | "ADMIN";

export type ClaimState = {
  status: "DRAFT" | "SUBMITTED" | "APPROVED" | "REJECTED" | "PAID";
  amount: AmountInput;
  submittedById: string;
  /** The manager of the claim's project, if any. */
  projectManagerId: string | null;
  managerApproved: boolean;
};

export function claimStep(claim: ClaimState): ClaimStep | null {
  if (claim.status === "SUBMITTED") {
    const needsManager = claim.projectManagerId !== null && claim.projectManagerId !== claim.submittedById;
    return needsManager && !claim.managerApproved ? "MANAGER" : "ACCOUNTS";
  }
  if (claim.status === "APPROVED") return "ADMIN";
  return null;
}

export type ClaimDecision =
  | { allowed: true; step: ClaimStep; /** Approving this step posts the claim to the books. */ posts: boolean }
  | { allowed: false; reason: string };

export function canDecideClaim(
  claim: ClaimState,
  actor: { id: string; roles: readonly RoleName[] },
  limit: AmountInput = DEFAULT_APPROVAL_LIMIT,
): ClaimDecision {
  const step = claimStep(claim);
  if (!step) return { allowed: false, reason: "This claim is not waiting for approval." };
  if (actor.id === claim.submittedById) return { allowed: false, reason: "You cannot approve your own claim." };
  const admin = can(actor.roles, "vouchers.approveAboveLimit");
  const above = toPaisa(claim.amount) > toPaisa(limit);

  if (step === "MANAGER") {
    const isManager = actor.id === claim.projectManagerId && can(actor.roles, "expenses.reviewOwnProjects");
    if (!isManager && !admin) return { allowed: false, reason: "The project's manager reviews this claim first." };
    return { allowed: true, step, posts: false };
  }
  if (step === "ACCOUNTS") {
    if (!can(actor.roles, "expenses.approve")) return { allowed: false, reason: "The accounts team approves this claim." };
    return { allowed: true, step, posts: !above || admin };
  }
  if (!admin) return { allowed: false, reason: "Claims above the approval limit need an Admin." };
  return { allowed: true, step, posts: true };
}
