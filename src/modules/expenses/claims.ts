/**
 * Expense claims (PRD EXP-1, EXP-3, PRJ-2): quick entry on a phone with a receipt photo, approved
 * by the project's manager, then the accounts team, then an Admin above the limit.
 *
 * Approval posts the claim:
 *   paid by the employee (from petty cash, an advance or their own pocket):  Dr expense  Cr 1230 Staff advances
 *   paid by the company from a cash, bank or wallet account:                 Dr expense  Cr that account
 */
import type { ClaimStatus } from "@prisma/client";
import { canDecideClaim, type ClaimState } from "../../lib/claim-approval.ts";
import { fromDbDate, toDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can, canViewVouchers } from "../../lib/permissions.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import { systemAccounts } from "../ledger/system-accounts.ts";
import type { Actor, Db, Tx } from "../ledger/types.ts";
import { createAndPostVoucherInTx } from "../ledger/vouchers.ts";
import { checkUpload, saveAttachmentInTx, type UploadedFile } from "./attachments.ts";
import { employeeForUser } from "./employees.ts";

/** Paid by the employee, out of petty cash, an advance or their own money. */
export const PAID_BY_EMPLOYEE = "EMPLOYEE";

export type ClaimInput = {
  companyId: string;
  date: string;
  amount: string;
  expenseAccountId: string;
  projectId?: string | null;
  description: string;
  /** PAID_BY_EMPLOYEE, or the id of the cash, bank or wallet account the company paid from. */
  paidFrom: string;
  /** The employee who spent the money; defaults to the one linked to the user's login. */
  employeeId?: string | null;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const claimInclude = {
  project: { select: { id: true, code: true, name: true, managerId: true } },
  employee: { select: { id: true, name: true } },
  expenseAccount: { select: { code: true, name: true } },
  paidFromAccount: { select: { code: true, name: true } },
  submittedBy: { select: { id: true, name: true } },
  managerApprovedBy: { select: { name: true } },
  approvedBy: { select: { name: true } },
  voucher: { select: { id: true, number: true } },
} as const;

function stateOf(claim: { status: ClaimStatus; amount: { toString(): string }; submittedById: string; managerApprovedById: string | null; project: { managerId: string | null } | null }): ClaimState {
  return {
    status: claim.status,
    amount: claim.amount.toString(),
    submittedById: claim.submittedById,
    projectManagerId: claim.project?.managerId ?? null,
    managerApproved: claim.managerApprovedById !== null,
  };
}

export async function submitClaim(db: Db, input: ClaimInput, actor: Actor, receipt?: UploadedFile | null): Promise<{ id: string }> {
  if (!can(actor.roles, "expenses.submit")) throw new LedgerError("NOT_ALLOWED", "Your role cannot submit expenses.");
  if (!ISO_DATE.test(input.date)) throw new LedgerError("INVALID_INPUT", "Choose the date of the expense.");
  let amount: bigint;
  try {
    amount = toPaisa(input.amount.trim());
  } catch {
    throw new LedgerError("INVALID_INPUT", "Enter the amount spent.");
  }
  if (amount <= 0n) throw new LedgerError("INVALID_INPUT", "Enter the amount spent.");
  const description = input.description.trim();
  if (!description) throw new LedgerError("INVALID_INPUT", "Say what it was for, e.g. CNG to the Savar site.");
  if (description.length > 300) throw new LedgerError("INVALID_INPUT", "Keep the description under 300 characters.");
  if (receipt) checkUpload(receipt);

  return db.$transaction(async (tx) => {
    const account = await tx.account.findFirst({ where: { id: input.expenseAccountId, companyId: input.companyId } });
    if (!account || account.type !== "EXPENSE" || account.isGroup || !account.active) {
      throw new LedgerError("INVALID_ACCOUNT", "Choose what kind of expense it is.");
    }

    const projectId = input.projectId?.trim() || null;
    if (projectId) {
      const project = await tx.project.findFirst({ where: { id: projectId, companyId: input.companyId } });
      if (!project) throw new LedgerError("INVALID_INPUT", "The project was not found.");
      if (project.status === "CLOSED" || project.status === "CANCELLED") throw new LedgerError("INVALID_INPUT", `Project ${project.code} is closed.`);
      // Project managers submit expenses against their own projects (PRD PRJ-2).
      if (!can(actor.roles, "projects.viewAll") && !canViewVouchers(actor.roles) && project.managerId !== actor.id) {
        throw new LedgerError("NOT_ALLOWED", "You can claim only against projects you manage.");
      }
    }

    let paidFromAccountId: string | null = null;
    let employeeId: string | null = input.employeeId?.trim() || null;
    if (input.paidFrom === PAID_BY_EMPLOYEE) {
      if (employeeId && !can(actor.roles, "documents.draft")) {
        const own = await employeeForUser(tx, input.companyId, actor.id);
        if (own?.id !== employeeId) throw new LedgerError("NOT_ALLOWED", "You can claim only for yourself.");
      }
      employeeId ??= (await employeeForUser(tx, input.companyId, actor.id))?.id ?? null;
      if (!employeeId) {
        throw new LedgerError("INVALID_INPUT", "Your login is not linked to an employee record yet. Ask the accountant to link it under Employees.");
      }
      const employee = await tx.party.findFirst({ where: { id: employeeId, companyId: input.companyId, isEmployee: true, active: true } });
      if (!employee) throw new LedgerError("INVALID_INPUT", "Choose the employee who spent the money.");
    } else {
      if (!can(actor.roles, "documents.draft")) {
        throw new LedgerError("NOT_ALLOWED", "Only the accounts team records expenses the company paid directly.");
      }
      const money = await tx.account.findFirst({ where: { id: input.paidFrom, companyId: input.companyId } });
      if (!money || !(money.isCash || money.isBank || money.isMobileWallet) || !money.active) {
        throw new LedgerError("INVALID_INPUT", "Choose who paid: the employee, or the company's cash, bank or wallet account.");
      }
      paidFromAccountId = money.id;
      employeeId = null;
    }

    const claim = await tx.expenseClaim.create({
      data: {
        companyId: input.companyId,
        submittedById: actor.id,
        employeeId,
        projectId,
        date: toDbDate(input.date),
        expenseAccountId: account.id,
        paidFromAccountId,
        amount: fromPaisa(amount),
        description,
        status: "SUBMITTED",
      },
    });
    if (receipt) await saveAttachmentInTx(tx, { companyId: input.companyId, ownerType: "expense_claim", ownerId: claim.id, file: receipt }, actor);
    await writeAudit(tx, { companyId: input.companyId, userId: actor.id, action: "SUBMIT", entity: "expense_claim", entityId: claim.id, after: { amount: fromPaisa(amount), description } });
    return { id: claim.id };
  });
}

async function postClaim(tx: Tx, claim: Awaited<ReturnType<typeof loadClaim>>, actor: Actor) {
  const staffAdvances = claim.paidFromAccountId
    ? null
    : (await systemAccounts(tx, claim.companyId, ["staffAdvances"], "expense claims")).staffAdvances;
  const amount = fromPaisa(toPaisa(claim.amount.toString()));
  const who = claim.employee?.name ?? claim.submittedBy.name;
  return createAndPostVoucherInTx(
    tx,
    {
      companyId: claim.companyId,
      type: claim.paidFromAccountId ? "PAYMENT" : "JOURNAL",
      date: fromDbDate(claim.date),
      narration: `Expense claim by ${who}: ${claim.description}`,
      lines: [
        { accountId: claim.expenseAccountId, debit: amount, projectId: claim.projectId, partyId: claim.employeeId, narration: claim.description },
        claim.paidFromAccountId
          ? { accountId: claim.paidFromAccountId, credit: amount }
          : { accountId: staffAdvances as string, credit: amount, partyId: claim.employeeId },
      ],
    },
    actor,
  );
}

async function loadClaim(tx: Tx | Db, claimId: string, companyId: string) {
  const claim = await tx.expenseClaim.findUnique({ where: { id: claimId }, include: claimInclude });
  if (!claim || claim.companyId !== companyId) throw new LedgerError("NOT_FOUND", "Claim not found.");
  return claim;
}

/** Approves or rejects the step the claim is waiting for. */
export async function decideClaim(
  db: Db,
  claimId: string,
  companyId: string,
  decision: { approve: boolean; reason?: string | null },
  actor: Actor,
): Promise<{ status: ClaimStatus; voucherNumber: string | null }> {
  return db.$transaction(async (tx) => {
    const claim = await loadClaim(tx, claimId, companyId);
    const rights = canDecideClaim(stateOf(claim), actor);
    if (!rights.allowed) throw new LedgerError("NOT_ALLOWED", rights.reason);
    const now = new Date();

    if (!decision.approve) {
      const reason = decision.reason?.trim();
      if (!reason) throw new LedgerError("INVALID_INPUT", "Say why the claim is rejected.");
      await tx.expenseClaim.update({ where: { id: claimId }, data: { status: "REJECTED", rejectionReason: reason.slice(0, 300) } });
      await writeAudit(tx, { companyId, userId: actor.id, action: "CANCEL", entity: "expense_claim", entityId: claimId, reason, after: { rejected: true } });
      return { status: "REJECTED" as const, voucherNumber: null };
    }

    if (rights.step === "MANAGER") {
      await tx.expenseClaim.update({ where: { id: claimId }, data: { managerApprovedById: actor.id, managerApprovedAt: now } });
      await writeAudit(tx, { companyId, userId: actor.id, action: "APPROVE", entity: "expense_claim", entityId: claimId, after: { step: "MANAGER" } });
      return { status: "SUBMITTED" as const, voucherNumber: null };
    }

    if (!rights.posts) {
      await tx.expenseClaim.update({ where: { id: claimId }, data: { status: "APPROVED", approvedById: actor.id, approvedAt: now } });
      await writeAudit(tx, { companyId, userId: actor.id, action: "APPROVE", entity: "expense_claim", entityId: claimId, after: { step: rights.step, waitsForAdmin: true } });
      return { status: "APPROVED" as const, voucherNumber: null };
    }

    const voucher = await postClaim(tx, claim, actor);
    await tx.expenseClaim.update({
      where: { id: claimId },
      data: { status: "PAID", approvedById: actor.id, approvedAt: now, voucherId: voucher.id },
    });
    await writeAudit(tx, { companyId, userId: actor.id, action: "APPROVE", entity: "expense_claim", entityId: claimId, after: { step: rights.step, voucher: voucher.number } });
    return { status: "PAID" as const, voucherNumber: voucher.number };
  });
}

/**
 * Claims for a list. "mine": submitted by the user. "review": waiting for the user's decision.
 * "all": every claim, for the accounts team and auditors.
 */
export async function listClaims(db: Db, companyId: string, view: "mine" | "review" | "all", actor: Actor) {
  const claims = await db.expenseClaim.findMany({
    where: {
      companyId,
      ...(view === "mine" ? { submittedById: actor.id } : {}),
      ...(view === "review" ? { status: { in: ["SUBMITTED", "APPROVED"] } } : {}),
    },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 300,
    include: claimInclude,
  });
  if (view === "all" && !canViewVouchers(actor.roles) && !can(actor.roles, "expenses.approve")) return [];
  return view === "review" ? claims.filter((claim) => canDecideClaim(stateOf(claim), actor).allowed) : claims;
}

export async function getClaim(db: Db, companyId: string, claimId: string) {
  const claim = await db.expenseClaim.findFirst({ where: { id: claimId, companyId }, include: claimInclude });
  return claim ? { ...claim, state: stateOf(claim) } : null;
}

/** Whether the user may open a claim: their own, one they review, or any for the accounts team. */
export function canSeeClaim(claim: { submittedById: string; project: { managerId: string | null } | null }, actor: Actor): boolean {
  return (
    claim.submittedById === actor.id ||
    claim.project?.managerId === actor.id ||
    canViewVouchers(actor.roles) ||
    can(actor.roles, "expenses.approve")
  );
}
