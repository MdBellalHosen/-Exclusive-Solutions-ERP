/**
 * Chart of accounts changes (PRD COA-1 to COA-3). Admin only.
 * Accounts are never deleted: an account with postings stays, and can be deactivated
 * once its balance is zero.
 */
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can } from "../../lib/permissions.ts";
import { isCostHead } from "../../lib/project-costing.ts";
import { writeAudit } from "./audit.ts";
import { LedgerError } from "./errors.ts";
import type { Actor, Db } from "./types.ts";

export type AccountFlags = {
  isCash?: boolean;
  isBank?: boolean;
  isMobileWallet?: boolean;
  isReceivable?: boolean;
  isPayable?: boolean;
  isTax?: boolean;
};

export type NewAccountInput = {
  companyId: string;
  parentId: string;
  code: string;
  name: string;
  /** A group organises other accounts and takes no postings. */
  isGroup: boolean;
  flags?: AccountFlags;
};

const CODE_PATTERN = /^\d{4,6}$/;

function requireAdmin(actor: Actor): void {
  if (!can(actor.roles, "settings.manage")) {
    throw new LedgerError("NOT_ALLOWED", "Only an Admin can change the chart of accounts.");
  }
}

function cleanName(name: string): string {
  const text = name.trim();
  if (!text) throw new LedgerError("INVALID_INPUT", "Give the account a name.");
  if (text.length > 120) throw new LedgerError("INVALID_INPUT", "Keep the name under 120 characters.");
  return text;
}

export async function createAccount(db: Db, input: NewAccountInput, actor: Actor): Promise<{ id: string }> {
  requireAdmin(actor);
  const code = input.code.trim();
  if (!CODE_PATTERN.test(code)) {
    throw new LedgerError("INVALID_INPUT", "The code must be 4 to 6 digits, e.g. 6150.");
  }
  const name = cleanName(input.name);

  return db.$transaction(async (tx) => {
    const parent = await tx.account.findUnique({ where: { id: input.parentId } });
    if (!parent || parent.companyId !== input.companyId) {
      throw new LedgerError("NOT_FOUND", "Choose the group this account belongs under.");
    }
    if (!parent.isGroup) {
      throw new LedgerError("INVALID_INPUT", `${parent.code} ${parent.name} is not a group, so nothing can go under it.`);
    }
    const taken = await tx.account.findUnique({
      where: { companyId_code: { companyId: input.companyId, code } },
    });
    if (taken) throw new LedgerError("INVALID_INPUT", `Code ${code} is already used by ${taken.name}.`);

    const flags = input.isGroup ? {} : (input.flags ?? {});
    const account = await tx.account.create({
      data: {
        companyId: input.companyId,
        code,
        name,
        type: parent.type,
        parentId: parent.id,
        isGroup: input.isGroup,
        isCash: Boolean(flags.isCash),
        isBank: Boolean(flags.isBank),
        isMobileWallet: Boolean(flags.isMobileWallet),
        isReceivable: Boolean(flags.isReceivable),
        isPayable: Boolean(flags.isPayable),
        isTax: Boolean(flags.isTax),
      },
    });

    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "CREATE",
      entity: "account",
      entityId: account.id,
      after: { code, name, parent: parent.code, isGroup: input.isGroup },
    });
    return { id: account.id };
  });
}

export async function renameAccount(
  db: Db,
  accountId: string,
  companyId: string,
  newName: string,
  actor: Actor,
): Promise<void> {
  requireAdmin(actor);
  const name = cleanName(newName);
  await db.$transaction(async (tx) => {
    const account = await tx.account.findUnique({ where: { id: accountId } });
    if (!account || account.companyId !== companyId) throw new LedgerError("NOT_FOUND", "Account not found.");
    if (account.name === name) return;
    await tx.account.update({ where: { id: accountId }, data: { name } });
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "account",
      entityId: accountId,
      before: { name: account.name },
      after: { name },
    });
  });
}

/**
 * Deactivates or reactivates an account. An account with a balance, or a group
 * with active accounts under it, cannot be deactivated.
 */
export async function setAccountActive(
  db: Db,
  accountId: string,
  companyId: string,
  active: boolean,
  actor: Actor,
): Promise<void> {
  requireAdmin(actor);
  await db.$transaction(async (tx) => {
    const account = await tx.account.findUnique({ where: { id: accountId } });
    if (!account || account.companyId !== companyId) throw new LedgerError("NOT_FOUND", "Account not found.");
    if (account.active === active) return;

    if (!active) {
      if (account.isGroup) {
        const activeChildren = await tx.account.count({ where: { parentId: accountId, active: true } });
        if (activeChildren > 0) {
          throw new LedgerError("INVALID_INPUT", "Deactivate the accounts under this group first.");
        }
      } else {
        const sums = await tx.ledgerEntry.aggregate({
          where: { accountId },
          _sum: { debit: true, credit: true },
        });
        const balance =
          toPaisa(sums._sum.debit?.toString() ?? "0") - toPaisa(sums._sum.credit?.toString() ?? "0");
        if (balance !== 0n) {
          throw new LedgerError(
            "INVALID_INPUT",
            `${account.code} ${account.name} has a balance of ${fromPaisa(balance)}. Move it to another account first.`,
          );
        }
      }
    } else if (account.parentId) {
      const parent = await tx.account.findUnique({ where: { id: account.parentId } });
      if (parent && !parent.active) {
        throw new LedgerError("INVALID_INPUT", `Reactivate the group ${parent.code} ${parent.name} first.`);
      }
    }

    await tx.account.update({ where: { id: accountId }, data: { active } });
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "account",
      entityId: accountId,
      before: { active: account.active },
      after: { active },
    });
  });
}

/** Sets the project budget head a cost account counts against, or clears it (counts as Other). */
export async function setAccountCostHead(
  db: Db,
  accountId: string,
  companyId: string,
  costHead: string | null,
  actor: Actor,
): Promise<void> {
  requireAdmin(actor);
  if (costHead !== null && !isCostHead(costHead)) throw new LedgerError("INVALID_INPUT", "Choose a budget head.");
  await db.$transaction(async (tx) => {
    const account = await tx.account.findUnique({ where: { id: accountId } });
    if (!account || account.companyId !== companyId) throw new LedgerError("NOT_FOUND", "Account not found.");
    if (account.type !== "EXPENSE" || account.isGroup) {
      throw new LedgerError("INVALID_INPUT", "Only cost accounts that take postings count against a project budget.");
    }
    if (account.costHead === costHead) return;
    await tx.account.update({ where: { id: accountId }, data: { costHead } });
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "account",
      entityId: accountId,
      before: { costHead: account.costHead },
      after: { costHead },
    });
  });
}
