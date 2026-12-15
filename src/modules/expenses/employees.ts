/**
 * Employees and their petty cash and advances (PRD EXP-2). Each employee is a party; what they
 * hold of the company's money sits in 1230 Staff advances under their name. Giving them cash is a
 * payment, money they hand back is a receipt, and their approved expense claims settle it.
 * A negative balance means the company owes the employee (they spent their own money).
 */
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can, canPostVoucher } from "../../lib/permissions.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import { partyStatement } from "../ledger/party-statement.ts";
import { SYSTEM_ACCOUNT_CODES, systemAccounts } from "../ledger/system-accounts.ts";
import type { Actor, Db, Tx } from "../ledger/types.ts";
import { createDraftVoucherInTx, postVoucherInTx } from "../ledger/vouchers.ts";

export type EmployeeInput = { companyId: string; name: string; phone?: string | null; userId?: string | null };

function requireDrafting(actor: Actor) {
  if (!can(actor.roles, "documents.draft")) throw new LedgerError("NOT_ALLOWED", "Your role cannot manage employees.");
}

async function checkLogin(tx: Tx, companyId: string, userId: string | null, exceptPartyId?: string) {
  if (!userId) return;
  const user = await tx.user.findFirst({ where: { id: userId, roles: { some: { companyId } } } });
  if (!user) throw new LedgerError("INVALID_INPUT", "Choose a login of this company.");
  const linked = await tx.party.findFirst({ where: { userId, ...(exceptPartyId ? { id: { not: exceptPartyId } } : {}) } });
  if (linked) throw new LedgerError("INVALID_INPUT", `That login is already linked to ${linked.name}.`);
}

function clean(input: EmployeeInput) {
  const name = input.name.trim();
  if (!name || name.length > 120) throw new LedgerError("INVALID_INPUT", "Enter the employee's name.");
  const phone = input.phone?.trim() || null;
  if (phone && !/^[+\d][\d -]{5,19}$/.test(phone)) throw new LedgerError("INVALID_INPUT", "Enter a valid phone number, or leave it empty.");
  return { name, phone, userId: input.userId?.trim() || null };
}

export async function createEmployee(db: Db, input: EmployeeInput, actor: Actor): Promise<{ id: string }> {
  requireDrafting(actor);
  const data = clean(input);
  return db.$transaction(async (tx) => {
    await checkLogin(tx, input.companyId, data.userId);
    const party = await tx.party.create({ data: { companyId: input.companyId, isEmployee: true, ...data } });
    await writeAudit(tx, { companyId: input.companyId, userId: actor.id, action: "CREATE", entity: "party", entityId: party.id, after: { employee: data.name } });
    return { id: party.id };
  });
}

export async function updateEmployee(db: Db, partyId: string, input: EmployeeInput & { active?: boolean }, actor: Actor) {
  requireDrafting(actor);
  const data = clean(input);
  await db.$transaction(async (tx) => {
    const existing = await tx.party.findUnique({ where: { id: partyId } });
    if (!existing || existing.companyId !== input.companyId || !existing.isEmployee) throw new LedgerError("NOT_FOUND", "Employee not found.");
    await checkLogin(tx, input.companyId, data.userId, partyId);
    await tx.party.update({ where: { id: partyId }, data: { ...data, ...(input.active === undefined ? {} : { active: input.active }) } });
    await writeAudit(tx, { companyId: input.companyId, userId: actor.id, action: "UPDATE", entity: "party", entityId: partyId, after: data });
  });
}

/** Employees with what each holds in advances (negative: the company owes them). */
export async function listEmployees(db: Db, companyId: string) {
  const [employees, account] = await Promise.all([
    db.party.findMany({
      where: { companyId, isEmployee: true },
      orderBy: [{ active: "desc" }, { name: "asc" }],
      include: { user: { select: { id: true, name: true, email: true } } },
    }),
    db.account.findFirst({ where: { companyId, code: SYSTEM_ACCOUNT_CODES.staffAdvances }, select: { id: true } }),
  ]);
  const sums = account
    ? await db.ledgerEntry.groupBy({
        by: ["partyId"],
        where: { companyId, accountId: account.id, partyId: { in: employees.map((e) => e.id) } },
        _sum: { debit: true, credit: true },
      })
    : [];
  return employees.map((employee) => {
    const row = sums.find((s) => s.partyId === employee.id);
    const held = toPaisa(row?._sum.debit?.toString() ?? "0") - toPaisa(row?._sum.credit?.toString() ?? "0");
    return { ...employee, advance: fromPaisa(held) };
  });
}

/** The employee record linked to a login, if any. */
export async function employeeForUser(db: Db | Tx, companyId: string, userId: string) {
  return db.party.findFirst({ where: { companyId, isEmployee: true, userId, active: true } });
}

/**
 * Gives an employee petty cash or an advance (a payment), or takes unused money back (a receipt).
 * Posted at once when the user may post it; above the approval limit it waits for an Admin.
 */
export async function moveAdvance(
  db: Db,
  input: { companyId: string; employeeId: string; date: string; amount: string; accountId: string; direction: "GIVE" | "RETURN"; reference?: string | null },
  actor: Actor,
): Promise<{ voucherId: string; status: "POSTED" | "SUBMITTED"; number: string | null }> {
  requireDrafting(actor);
  let amount: bigint;
  try {
    amount = toPaisa(input.amount.trim());
  } catch {
    throw new LedgerError("INVALID_INPUT", "Enter the amount.");
  }
  if (amount <= 0n) throw new LedgerError("INVALID_INPUT", "Enter the amount.");
  return db.$transaction(async (tx) => {
    const employee = await tx.party.findFirst({ where: { id: input.employeeId, companyId: input.companyId, isEmployee: true } });
    if (!employee) throw new LedgerError("INVALID_INPUT", "Choose the employee.");
    const money = await tx.account.findFirst({ where: { id: input.accountId, companyId: input.companyId } });
    if (!money || !(money.isCash || money.isBank || money.isMobileWallet)) {
      throw new LedgerError("INVALID_INPUT", "Choose the cash, bank or wallet account.");
    }
    const { staffAdvances } = await systemAccounts(tx, input.companyId, ["staffAdvances"], "staff advances");
    const give = input.direction === "GIVE";
    const draft = await createDraftVoucherInTx(
      tx,
      {
        companyId: input.companyId,
        type: give ? "PAYMENT" : "RECEIPT",
        date: input.date,
        narration: give ? `Petty cash / advance to ${employee.name}` : `Unused advance returned by ${employee.name}`,
        reference: input.reference,
        lines: give
          ? [
              { accountId: staffAdvances, debit: fromPaisa(amount), partyId: employee.id },
              { accountId: money.id, credit: fromPaisa(amount), partyId: employee.id },
            ]
          : [
              { accountId: money.id, debit: fromPaisa(amount), partyId: employee.id },
              { accountId: staffAdvances, credit: fromPaisa(amount), partyId: employee.id },
            ],
      },
      actor,
    );
    const rights = canPostVoucher({
      actorId: actor.id,
      actorRoles: actor.roles,
      createdById: actor.id,
      voucherType: give ? "PAYMENT" : "RECEIPT",
      amount: fromPaisa(amount),
    });
    if (rights.allowed) {
      const posted = await postVoucherInTx(tx, draft.id, input.companyId, actor);
      return { voucherId: draft.id, status: "POSTED" as const, number: posted.number };
    }
    await tx.voucher.update({ where: { id: draft.id }, data: { status: "SUBMITTED", submittedById: actor.id, submittedAt: new Date() } });
    return { voucherId: draft.id, status: "SUBMITTED" as const, number: null };
  });
}

/** The employee's advance account for a period, with a running balance of what they hold. */
export function employeeStatement(db: Db, companyId: string, employeeId: string, from: string, to: string) {
  return partyStatement(db, companyId, employeeId, [SYSTEM_ACCOUNT_CODES.staffAdvances], from, to);
}
