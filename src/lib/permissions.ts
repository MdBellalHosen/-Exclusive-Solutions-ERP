/**
 * Roles and what each may do (PRD: "Roles and permissions").
 * Every server action and page checks these; hiding a button is never enough.
 */
import { formatTaka, toPaisa, type AmountInput } from "./money.ts";

/** Matches the Role enum in prisma/schema.prisma. */
export const ROLES = [
  "ADMIN",
  "ACCOUNTANT",
  "ACCOUNTS_ASSISTANT",
  "PROJECT_MANAGER",
  "AUDITOR",
] as const;

export type RoleName = (typeof ROLES)[number];

export const ROLE_LABELS: Record<RoleName, string> = {
  ADMIN: "Admin",
  ACCOUNTANT: "Accountant",
  ACCOUNTS_ASSISTANT: "Accounts assistant",
  PROJECT_MANAGER: "Project manager",
  AUDITOR: "Auditor",
};

export const PERMISSIONS = [
  /** Create and edit drafts of vouchers, invoices and bills. */
  "documents.draft",
  /** Post vouchers, invoices and bills to the ledger. */
  "documents.post",
  /** Approve vouchers above the approval limit. */
  "vouchers.approveAboveLimit",
  "attachments.upload",
  "banking.view",
  "banking.reconcile",
  "expenses.submit",
  /** First-level review of claims on the reviewer's own projects. */
  "expenses.reviewOwnProjects",
  "expenses.approve",
  "projects.viewOwn",
  "projects.viewAll",
  "reports.view",
  "reports.export",
  "periods.lock",
  "users.manage",
  "settings.manage",
  /** Read the audit trail and run the books health check. */
  "audit.view",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<RoleName, readonly Permission[]> = {
  ADMIN: PERMISSIONS,
  ACCOUNTANT: [
    "documents.draft",
    "documents.post",
    "attachments.upload",
    "banking.view",
    "banking.reconcile",
    "expenses.submit",
    "expenses.approve",
    "projects.viewAll",
    "reports.view",
    "reports.export",
  ],
  ACCOUNTS_ASSISTANT: ["documents.draft", "attachments.upload", "expenses.submit"],
  PROJECT_MANAGER: [
    "attachments.upload",
    "expenses.submit",
    "expenses.reviewOwnProjects",
    "projects.viewOwn",
  ],
  AUDITOR: ["banking.view", "projects.viewAll", "reports.view", "reports.export", "audit.view"],
};

export function isRole(value: string): value is RoleName {
  return (ROLES as readonly string[]).includes(value);
}

/** All permissions granted by any of the given roles. */
export function permissionsFor(roles: readonly RoleName[]): Set<Permission> {
  return new Set(roles.flatMap((role) => ROLE_PERMISSIONS[role]));
}

export function can(roles: readonly RoleName[], permission: Permission): boolean {
  return roles.some((role) => ROLE_PERMISSIONS[role].includes(permission));
}

/** Who may open the voucher list and voucher pages: people who enter them and people who review the books. */
export function canViewVouchers(roles: readonly RoleName[]): boolean {
  return can(roles, "documents.draft") || can(roles, "reports.view");
}

/** Which projects a user may open: all of them, only those they manage, or none. */
export function projectAccess(roles: readonly RoleName[]): "all" | "own" | "none" {
  if (canViewVouchers(roles) || can(roles, "projects.viewAll")) return "all";
  if (can(roles, "projects.viewOwn")) return "own";
  return "none";
}

/** Roles that must use an authenticator app (PRD: 2FA for Admin and Accountant). */
export const TWO_FACTOR_REQUIRED_ROLES: readonly RoleName[] = ["ADMIN", "ACCOUNTANT"];

/**
 * TEMPORARY: off while the team tests the app. Set back to true before real books go in.
 * REQUIRE_TWO_FACTOR ("true" or "false") overrides this without a code change.
 */
const TWO_FACTOR_RULE_DEFAULT: boolean = false;

export function requiresTwoFactor(roles: readonly RoleName[]): boolean {
  const setting = process.env.REQUIRE_TWO_FACTOR;
  const ruleOn = setting === "true" || (setting !== "false" && TWO_FACTOR_RULE_DEFAULT);
  if (!ruleOn) return false;
  return roles.some((role) => TWO_FACTOR_REQUIRED_ROLES.includes(role));
}

/** Payment vouchers above this need Admin approval (PRD; configurable later in settings). */
export const DEFAULT_APPROVAL_LIMIT = "50000";

export type PostingCheck = { allowed: true; needsApproval: boolean } | { allowed: false; reason: string };

/** PRD approval rule: only payment vouchers above the limit need an Admin's approval. */
export function needsAdminApproval(
  voucherType: string,
  amount: AmountInput,
  limit: AmountInput = DEFAULT_APPROVAL_LIMIT,
): boolean {
  return voucherType === "PAYMENT" && toPaisa(amount) > toPaisa(limit);
}

/**
 * Whether a user may post a voucher to the ledger.
 * Accountants and Admins post vouchers, their own included. A payment voucher
 * above the limit also needs an Admin's approval; the Admin may be the one who entered it.
 */
export function canPostVoucher(input: {
  actorId: string;
  actorRoles: readonly RoleName[];
  createdById: string;
  voucherType: string;
  amount: AmountInput;
  limit?: AmountInput;
}): PostingCheck {
  const { actorRoles, voucherType, amount } = input;
  const limit = input.limit ?? DEFAULT_APPROVAL_LIMIT;

  if (!can(actorRoles, "documents.post")) {
    return { allowed: false, reason: "Your role cannot post vouchers." };
  }
  if (!needsAdminApproval(voucherType, amount, limit)) {
    return { allowed: true, needsApproval: false };
  }
  if (!can(actorRoles, "vouchers.approveAboveLimit")) {
    return {
      allowed: false,
      reason: `Payment vouchers above ${formatTaka(limit)} need an Admin's approval.`,
    };
  }
  // Admins have full control, so an Admin may approve a payment they entered themselves.
  // The approval is still recorded against their name in the audit trail.
  return { allowed: true, needsApproval: true };
}
