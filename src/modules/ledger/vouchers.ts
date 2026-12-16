/**
 * Vouchers and posting (PRD VCH-1 to VCH-5).
 *
 * Draft → Submitted → Posted. Posting is the only way anything reaches
 * ledger_entries, and it happens in one database transaction: check the period,
 * give the voucher its number, write the entries, update monthly balances and
 * record the audit log. A posted voucher is never changed; it is reversed.
 */
import type { Voucher, VoucherLine, VoucherType } from "@prisma/client";
import { formatDate, fromDbDate, toDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can, canPostVoucher, type Permission } from "../../lib/permissions.ts";
import { checkVoucherLines, formatVoucherNumber } from "../../lib/voucher.ts";
import { checkBillSettlements, issueVdsCertificate } from "../purchases/settlement-hooks.ts";
import { writeAudit } from "./audit.ts";
import { LedgerError } from "./errors.ts";
import { SYSTEM_ACCOUNT_CODES } from "./system-accounts.ts";
import {
  MANUAL_VOUCHER_TYPES,
  type Actor,
  type Db,
  type Tx,
  type VoucherInput,
  type VoucherLineInput,
} from "./types.ts";

type CleanLine = {
  accountId: string;
  debit: string;
  credit: string;
  partyId: string | null;
  projectId: string | null;
  narration: string | null;
  currency?: string;
  fxRate?: string;
  foreignAmount?: string | null;
};

type VoucherWithLines = Voucher & { lines: VoucherLine[] };

function clean(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? text : null;
}

function amountText(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "0";
  const text = String(value).trim();
  return text === "" ? "0" : text;
}

function cleanLines(lines: readonly VoucherLineInput[]): CleanLine[] {
  return lines.map((line) => ({
    accountId: line.accountId?.trim() ?? "",
    debit: amountText(line.debit),
    credit: amountText(line.credit),
    partyId: clean(line.partyId),
    projectId: clean(line.projectId),
    narration: clean(line.narration),
    ...(line.currency && line.currency !== "BDT"
      ? { currency: line.currency, fxRate: line.fxRate ?? "1", foreignAmount: line.foreignAmount ?? null }
      : {}),
  }));
}

function requirePermission(actor: Actor, permission: Permission, message: string): void {
  if (!can(actor.roles, permission)) throw new LedgerError("NOT_ALLOWED", message);
}

function requireManualType(type: string): void {
  if (!(MANUAL_VOUCHER_TYPES as readonly string[]).includes(type)) {
    throw new LedgerError("INVALID_INPUT", "Choose a payment, receipt, journal or contra voucher.");
  }
}

async function findFiscalYear(tx: Tx, companyId: string, date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new LedgerError("INVALID_INPUT", "Choose a valid date.");
  }
  const day = toDbDate(date);
  const year = await tx.fiscalYear.findFirst({
    where: { companyId, startDate: { lte: day }, endDate: { gte: day } },
  });
  if (!year) {
    throw new LedgerError(
      "NO_FISCAL_YEAR",
      `There is no fiscal year for ${formatDate(date)}. An Admin can add it under Settings → Periods.`,
    );
  }
  return year;
}

/**
 * Checks lines against the books: balanced, real postable accounts, and the rules
 * for each voucher type. Returns the lines with amounts in a fixed format.
 */
async function checkLines(
  tx: Tx,
  companyId: string,
  type: VoucherType,
  input: CleanLine[],
  options: { allowInactive?: boolean } = {},
): Promise<{ lines: CleanLine[]; total: string }> {
  const check = checkVoucherLines(input);
  if (!check.ok) {
    const unbalanced = check.errors.some((error) => error.startsWith("Total debit"));
    throw new LedgerError(unbalanced ? "UNBALANCED" : "INVALID_INPUT", check.errors.join(" "));
  }
  const lines = input.map((line) => ({
    ...line,
    debit: fromPaisa(toPaisa(line.debit)),
    credit: fromPaisa(toPaisa(line.credit)),
  }));

  const accounts = await tx.account.findMany({
    where: { companyId, id: { in: [...new Set(lines.map((line) => line.accountId))] } },
    select: {
      id: true,
      code: true,
      name: true,
      isGroup: true,
      active: true,
      isCash: true,
      isBank: true,
      isMobileWallet: true,
    },
  });
  const byId = new Map(accounts.map((account) => [account.id, account]));

  const errors: string[] = [];
  lines.forEach((line, i) => {
    const account = byId.get(line.accountId);
    if (!account) {
      errors.push(`Line ${i + 1}: the account was not found.`);
    } else if (account.isGroup) {
      errors.push(`Line ${i + 1}: ${account.code} ${account.name} is a group. Choose an account under it.`);
    } else if (!account.active && !options.allowInactive) {
      errors.push(`Line ${i + 1}: ${account.code} ${account.name} is inactive.`);
    }
  });
  if (errors.length) throw new LedgerError("INVALID_ACCOUNT", errors.join(" "));

  const isMoneyAccount = (accountId: string) => {
    const account = byId.get(accountId);
    return Boolean(account && (account.isCash || account.isBank || account.isMobileWallet));
  };
  if (type === "PAYMENT" && !lines.some((l) => toPaisa(l.credit) > 0n && isMoneyAccount(l.accountId))) {
    throw new LedgerError(
      "INVALID_INPUT",
      "A payment voucher must pay out of a cash, bank or wallet account (a credit line).",
    );
  }
  if (type === "RECEIPT" && !lines.some((l) => toPaisa(l.debit) > 0n && isMoneyAccount(l.accountId))) {
    throw new LedgerError(
      "INVALID_INPUT",
      "A receipt voucher must bring money into a cash, bank or wallet account (a debit line).",
    );
  }
  if (type === "CONTRA" && !lines.every((l) => isMoneyAccount(l.accountId))) {
    throw new LedgerError(
      "INVALID_INPUT",
      "A contra voucher only moves money between cash, bank and wallet accounts.",
    );
  }

  const partyIds = [...new Set(lines.flatMap((line) => (line.partyId ? [line.partyId] : [])))];
  if (partyIds.length) {
    const found = await tx.party.count({ where: { companyId, id: { in: partyIds } } });
    if (found !== partyIds.length) {
      throw new LedgerError("INVALID_INPUT", "A customer, supplier or employee on this voucher was not found.");
    }
  }
  const projectIds = [...new Set(lines.flatMap((line) => (line.projectId ? [line.projectId] : [])))];
  if (projectIds.length) {
    const found = await tx.project.count({ where: { companyId, id: { in: projectIds } } });
    if (found !== projectIds.length) {
      throw new LedgerError("INVALID_INPUT", "A project on this voucher was not found.");
    }
  }

  return { lines, total: check.totalDebit };
}

/** Creates a draft voucher. Saving is refused unless debit equals credit (VCH-3). */
export async function createDraftVoucher(
  db: Db,
  input: VoucherInput,
  actor: Actor,
): Promise<{ id: string }> {
  return db.$transaction((tx) => createDraftVoucherInTx(tx, input, actor));
}

/** Creates a draft voucher inside a transaction the caller already holds. */
export async function createDraftVoucherInTx(tx: Tx, input: VoucherInput, actor: Actor): Promise<{ id: string }> {
  requirePermission(actor, "documents.draft", "Your role cannot create vouchers.");
  requireManualType(input.type);

  const year = await findFiscalYear(tx, input.companyId, input.date);
  const { lines, total } = await checkLines(tx, input.companyId, input.type, cleanLines(input.lines));

  const voucher = await tx.voucher.create({
    data: {
      companyId: input.companyId,
      fiscalYearId: year.id,
      type: input.type,
      date: toDbDate(input.date),
      narration: clean(input.narration),
      reference: clean(input.reference),
      totalAmount: total,
      createdById: actor.id,
      lines: { create: lines.map((line, i) => ({ lineNo: i + 1, ...line })) },
    },
  });

  await writeAudit(tx, {
    companyId: input.companyId,
    userId: actor.id,
    action: "CREATE",
    entity: "voucher",
    entityId: voucher.id,
    after: { type: input.type, date: input.date, total },
  });
  return { id: voucher.id };
}

/** Replaces a draft's details and lines. Only drafts can be edited. */
export async function updateDraftVoucher(
  db: Db,
  voucherId: string,
  input: VoucherInput,
  actor: Actor,
): Promise<{ id: string }> {
  requirePermission(actor, "documents.draft", "Your role cannot edit vouchers.");
  requireManualType(input.type);

  return db.$transaction(async (tx) => {
    const existing = await tx.voucher.findUnique({ where: { id: voucherId } });
    if (!existing || existing.companyId !== input.companyId) {
      throw new LedgerError("NOT_FOUND", "Voucher not found.");
    }
    if (existing.status !== "DRAFT") {
      throw new LedgerError("INVALID_STATUS", "Only draft vouchers can be edited.");
    }
    if ((await tx.allocation.count({ where: { voucherId } })) > 0) {
      throw new LedgerError(
        "INVALID_STATUS",
        "This voucher settles bills or invoices, so it cannot be edited here. Cancel it and record the payment again.",
      );
    }

    const year = await findFiscalYear(tx, input.companyId, input.date);
    const { lines, total } = await checkLines(tx, input.companyId, input.type, cleanLines(input.lines));

    await tx.voucherLine.deleteMany({ where: { voucherId } });
    await tx.voucher.update({
      where: { id: voucherId },
      data: {
        fiscalYearId: year.id,
        type: input.type,
        date: toDbDate(input.date),
        narration: clean(input.narration),
        reference: clean(input.reference),
        totalAmount: total,
        lines: { create: lines.map((line, i) => ({ lineNo: i + 1, ...line })) },
      },
    });

    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "voucher",
      entityId: voucherId,
      before: { type: existing.type, date: fromDbDate(existing.date), total: existing.totalAmount.toString() },
      after: { type: input.type, date: input.date, total },
    });
    return { id: voucherId };
  });
}

async function changeStatus(
  db: Db,
  voucherId: string,
  companyId: string,
  actor: Actor,
  from: Voucher["status"][],
  change: { status: Voucher["status"]; action: "SUBMIT" | "CANCEL"; message: string },
): Promise<void> {
  await db.$transaction(async (tx) => {
    const updated = await tx.voucher.updateMany({
      where: { id: voucherId, companyId, status: { in: from } },
      data:
        change.status === "SUBMITTED"
          ? { status: "SUBMITTED", submittedById: actor.id, submittedAt: new Date() }
          : { status: change.status },
    });
    if (updated.count !== 1) {
      const exists = await tx.voucher.findFirst({ where: { id: voucherId, companyId }, select: { id: true } });
      throw exists
        ? new LedgerError("INVALID_STATUS", change.message)
        : new LedgerError("NOT_FOUND", "Voucher not found.");
    }
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: change.action,
      entity: "voucher",
      entityId: voucherId,
    });
  });
}

/** Sends a draft for posting (and approval, when needed). */
export async function submitVoucher(db: Db, voucherId: string, companyId: string, actor: Actor) {
  requirePermission(actor, "documents.draft", "Your role cannot submit vouchers.");
  await changeStatus(db, voucherId, companyId, actor, ["DRAFT"], {
    status: "SUBMITTED",
    action: "SUBMIT",
    message: "Only draft vouchers can be submitted.",
  });
}

/** Cancels a draft or submitted voucher. Posted vouchers are reversed instead. */
export async function cancelVoucher(db: Db, voucherId: string, companyId: string, actor: Actor) {
  requirePermission(actor, "documents.draft", "Your role cannot cancel vouchers.");
  await changeStatus(db, voucherId, companyId, actor, ["DRAFT", "SUBMITTED"], {
    status: "CANCELLED",
    action: "CANCEL",
    message: "Only draft or submitted vouchers can be cancelled. Reverse a posted voucher instead.",
  });
}

/** The posting itself; callers have already checked who may post. */
/**
 * Refuses income or cost lines tagged to a closed or cancelled project. Receivable, retention and
 * payable lines still post, so the customer can pay and suppliers can be paid after closing.
 */
async function checkClosedProjects(tx: Tx, companyId: string, lines: { accountId: string; projectId: string | null }[]) {
  const tagged = lines.filter((line) => line.projectId);
  if (tagged.length === 0) return;
  const closed = await tx.project.findMany({
    where: { companyId, id: { in: tagged.map((line) => line.projectId as string) }, status: { in: ["CLOSED", "CANCELLED"] } },
    select: { id: true, code: true, status: true },
  });
  if (closed.length === 0) return;
  const profitAccounts = await tx.account.findMany({
    where: { id: { in: tagged.map((line) => line.accountId) }, type: { in: ["INCOME", "EXPENSE"] } },
    select: { id: true },
  });
  const blocked = tagged.find(
    (line) => profitAccounts.some((a) => a.id === line.accountId) && closed.some((p) => p.id === line.projectId),
  );
  if (blocked) {
    const project = closed.find((p) => p.id === blocked.projectId)!;
    throw new LedgerError(
      "INVALID_INPUT",
      `Project ${project.code} is ${project.status === "CLOSED" ? "closed" : "cancelled"}, so no more income or costs can be posted to it. Reopen it on the project page first.`,
    );
  }
}

async function postInTransaction(
  tx: Tx,
  voucher: VoucherWithLines,
  actor: Actor,
  options: { approved: boolean; allowInactive: boolean },
): Promise<{ id: string; number: string }> {
  const [year, period] = await Promise.all([
    tx.fiscalYear.findUnique({ where: { id: voucher.fiscalYearId } }),
    tx.fiscalPeriod.findFirst({
      where: {
        fiscalYearId: voucher.fiscalYearId,
        startDate: { lte: voucher.date },
        endDate: { gte: voucher.date },
      },
    }),
  ]);
  if (!year || !period) {
    throw new LedgerError("NO_FISCAL_YEAR", `There is no open period for ${formatDate(fromDbDate(voucher.date))}.`);
  }
  if (year.status === "LOCKED" || period.status === "LOCKED") {
    throw new LedgerError(
      "PERIOD_LOCKED",
      `${period.label} is locked, so nothing can be posted in it. An Admin can unlock it under Settings → Periods.`,
    );
  }

  const { lines, total } = await checkLines(
    tx,
    voucher.companyId,
    voucher.type,
    voucher.lines.map((line) => ({
      accountId: line.accountId,
      debit: line.debit.toString(),
      credit: line.credit.toString(),
      partyId: line.partyId,
      projectId: line.projectId,
      narration: line.narration,
    })),
    { allowInactive: options.allowInactive },
  );

  // A closed project's profit is final (PRD PRJ-6); collections and payments may still settle it.
  await checkClosedProjects(tx, voucher.companyId, voucher.lines);

  // A payment settling bills must not pay more than is still owed on them.
  await checkBillSettlements(tx, voucher.id);

  // Claim the voucher first, so two people posting at once cannot both succeed.
  const claimed = await tx.voucher.updateMany({
    where: { id: voucher.id, status: { in: ["DRAFT", "SUBMITTED"] } },
    data: {
      status: "POSTED",
      postedAt: new Date(),
      approvedById: options.approved ? actor.id : null,
      totalAmount: total,
    },
  });
  if (claimed.count !== 1) {
    throw new LedgerError("CONFLICT", "This voucher was just posted or changed by someone else. Reload the page.");
  }

  // Numbers come from a locked counter row, so posted vouchers have no gaps or duplicates.
  const sequenceKey = { companyId: voucher.companyId, fiscalYearId: year.id, type: voucher.type };
  await tx.voucherSequence.createMany({ data: [{ ...sequenceKey, lastNumber: 0 }], skipDuplicates: true });
  const sequence = await tx.voucherSequence.update({
    where: { companyId_fiscalYearId_type: sequenceKey },
    data: { lastNumber: { increment: 1 } },
  });
  const number = formatVoucherNumber(voucher.type, year.code, sequence.lastNumber);
  await tx.voucher.update({ where: { id: voucher.id }, data: { number } });

  await tx.ledgerEntry.createMany({
    data: voucher.lines.map((line, i) => ({
      companyId: voucher.companyId,
      voucherId: voucher.id,
      voucherLineId: line.id,
      date: voucher.date,
      accountId: line.accountId,
      debit: lines[i].debit,
      credit: lines[i].credit,
      partyId: line.partyId,
      projectId: line.projectId,
      currency: line.currency,
      fxRate: line.fxRate,
      foreignAmount: line.foreignAmount,
    })),
  });

  const totals = new Map<string, { debit: bigint; credit: bigint }>();
  for (const line of lines) {
    const sum = totals.get(line.accountId) ?? { debit: 0n, credit: 0n };
    sum.debit += toPaisa(line.debit);
    sum.credit += toPaisa(line.credit);
    totals.set(line.accountId, sum);
  }
  await tx.monthlyBalance.createMany({
    data: [...totals.keys()].map((accountId) => ({
      companyId: voucher.companyId,
      accountId,
      fiscalPeriodId: period.id,
    })),
    skipDuplicates: true,
  });
  for (const [accountId, sum] of totals) {
    await tx.monthlyBalance.update({
      where: { accountId_fiscalPeriodId: { accountId, fiscalPeriodId: period.id } },
      data: { debit: { increment: fromPaisa(sum.debit) }, credit: { increment: fromPaisa(sum.credit) } },
    });
  }

  // VAT withheld from a supplier gets its Mushak 6.6 certificate when the payment is posted.
  await issueVdsCertificate(tx, { id: voucher.id, companyId: voucher.companyId, fiscalYearId: year.id, date: voucher.date }, year.code);

  await writeAudit(tx, {
    companyId: voucher.companyId,
    userId: actor.id,
    action: "POST",
    entity: "voucher",
    entityId: voucher.id,
    after: { number, total, approved: options.approved },
  });

  return { id: voucher.id, number };
}

/**
 * Posts a draft or submitted voucher to the ledger.
 * Payment vouchers above the approval limit need an Admin who did not create them.
 */
export async function postVoucher(
  db: Db,
  voucherId: string,
  companyId: string,
  actor: Actor,
  options: { approvalLimit?: string } = {},
): Promise<{ id: string; number: string }> {
  return db.$transaction((tx) => postVoucherInTx(tx, voucherId, companyId, actor, options));
}

/** Posts a draft or submitted voucher inside a transaction the caller already holds. */
export async function postVoucherInTx(
  tx: Tx,
  voucherId: string,
  companyId: string,
  actor: Actor,
  options: { approvalLimit?: string } = {},
): Promise<{ id: string; number: string }> {
  const voucher = await tx.voucher.findUnique({
    where: { id: voucherId },
    include: { lines: { orderBy: { lineNo: "asc" } } },
  });
  if (!voucher || voucher.companyId !== companyId) {
    throw new LedgerError("NOT_FOUND", "Voucher not found.");
  }
  if (voucher.status !== "DRAFT" && voucher.status !== "SUBMITTED") {
    throw new LedgerError("INVALID_STATUS", "Only draft or submitted vouchers can be posted.");
  }

  const rights = canPostVoucher({
    actorId: actor.id,
    actorRoles: actor.roles,
    createdById: voucher.createdById,
    voucherType: voucher.type,
    amount: voucher.totalAmount.toString(),
    limit: options.approvalLimit,
  });
  if (!rights.allowed) throw new LedgerError("NOT_ALLOWED", rights.reason);

  return postInTransaction(tx, voucher, actor, {
    approved: rights.needsApproval,
    allowInactive: false,
  });
}

/**
 * Cancels a posted voucher's effect with a new journal voucher that swaps every
 * debit and credit (PRD VCH-5). The original stays in the books, linked to its reversal.
 */
export async function reverseVoucher(
  db: Db,
  voucherId: string,
  companyId: string,
  actor: Actor,
  input: { date: string; reason: string },
): Promise<{ id: string; number: string }> {
  return db.$transaction((tx) => reverseVoucherInTx(tx, voucherId, companyId, actor, input));
}

/** Reverses a posted voucher inside a transaction the caller already holds. */
export async function reverseVoucherInTx(
  tx: Tx,
  voucherId: string,
  companyId: string,
  actor: Actor,
  input: { date: string; reason: string; allowOpening?: boolean },
): Promise<{ id: string; number: string }> {
  requirePermission(actor, "documents.post", "Your role cannot reverse vouchers.");
  const reason = input.reason.trim();
  if (!reason) throw new LedgerError("INVALID_INPUT", "Give a reason for the reversal.");

  const original = await tx.voucher.findUnique({
    where: { id: voucherId },
    include: { lines: { orderBy: { lineNo: "asc" } }, reversedBy: { select: { id: true } } },
  });
  if (!original || original.companyId !== companyId) {
    throw new LedgerError("NOT_FOUND", "Voucher not found.");
  }
  if (original.status !== "POSTED") {
    throw new LedgerError("INVALID_STATUS", "Only posted vouchers can be reversed.");
  }
  if (original.reversedBy) {
    throw new LedgerError("ALREADY_REVERSED", `${original.number} has already been reversed.`);
  }
  if (original.reference === OPENING_DOCUMENT_REFERENCE && !input.allowOpening) {
    throw new LedgerError(
      "INVALID_INPUT",
      `${original.number} brought a balance over from the old books. Remove it on the Opening balances page instead.`,
    );
  }
  if (original.type === "SALES" || original.type === "PURCHASE") {
    throw new LedgerError(
      "INVALID_INPUT",
      `${original.number} comes from an invoice or bill. Correct it with a credit or debit note on that document.`,
    );
  }
  if (original.type === "CREDIT_NOTE") {
    throw new LedgerError(
      "INVALID_INPUT",
      `${original.number} is a credit note and cannot be reversed. If it was wrong, raise a new invoice for the difference.`,
    );
  }
  if (original.type === "DEBIT_NOTE") {
    throw new LedgerError(
      "INVALID_INPUT",
      `${original.number} is a debit note and cannot be reversed. If it was wrong, enter another debit note the other way.`,
    );
  }

  const year = await findFiscalYear(tx, companyId, input.date);
  const reversal = await tx.voucher.create({
    data: {
      companyId,
      fiscalYearId: year.id,
      type: "JOURNAL",
      date: toDbDate(input.date),
      narration: `Reversal of ${original.number}: ${reason}`,
      reference: original.number,
      totalAmount: original.totalAmount,
      createdById: actor.id,
      reversalOfId: original.id,
      lines: {
        create: original.lines.map((line) => ({
          lineNo: line.lineNo,
          accountId: line.accountId,
          debit: line.credit,
          credit: line.debit,
          partyId: line.partyId,
          projectId: line.projectId,
          narration: line.narration,
          currency: line.currency,
          fxRate: line.fxRate,
          foreignAmount: line.foreignAmount,
        })),
      },
    },
    include: { lines: { orderBy: { lineNo: "asc" } } },
  });

  const posted = await postInTransaction(tx, reversal, actor, { approved: false, allowInactive: true });

  // A reversed receipt no longer settles its invoices: add matching negative settlements,
  // so the history stays and the invoices are open again.
  const allocations = await tx.allocation.findMany({ where: { voucherId: original.id } });
  if (allocations.length) {
    const negate = (value: { toString(): string }) => fromPaisa(-toPaisa(value.toString()));
    await tx.allocation.createMany({
      data: allocations.map((a) => ({
        companyId,
        voucherId: posted.id,
        invoiceId: a.invoiceId,
        billId: a.billId,
        amount: negate(a.amount),
        retentionAmount: negate(a.retentionAmount),
        foreignAmount: a.foreignAmount === null ? null : negate(a.foreignAmount),
        vdsAmount: negate(a.vdsAmount),
        incomeTaxAmount: negate(a.incomeTaxAmount),
        certificateNo: a.certificateNo,
      })),
    });
  }

  await writeAudit(tx, {
    companyId,
    userId: actor.id,
    action: "REVERSE",
    entity: "voucher",
    entityId: original.id,
    reason,
    after: { reversal: posted.number },
  });
  return posted;
}

/** Reference that marks the opening-balance journal (PRD COA-4). */
export const OPENING_BALANCES_REFERENCE = "Opening balances";

/** Reference on every voucher posted for a go-live invoice, bill or advance (src/modules/setup/opening-documents.ts). */
export const OPENING_DOCUMENT_REFERENCE = "Opening document";

/**
 * Balances kept per customer, supplier or employee come in as opening documents, so that receipts,
 * payments and aging work from day one; the account journal refuses them.
 */
async function checkOpeningAccounts(tx: Tx, companyId: string, accountIds: string[]) {
  const partyKept = await tx.account.findFirst({
    where: {
      companyId,
      id: { in: accountIds },
      OR: [
        { isReceivable: true },
        { isPayable: true },
        { code: { in: [SYSTEM_ACCOUNT_CODES.customerAdvances, SYSTEM_ACCOUNT_CODES.supplierAdvances, SYSTEM_ACCOUNT_CODES.staffAdvances] } },
      ],
    },
    select: { code: true, name: true },
  });
  if (partyKept) {
    throw new LedgerError(
      "INVALID_ACCOUNT",
      `${partyKept.code} ${partyKept.name} is kept per customer, supplier or employee. Enter it as unpaid invoices, unpaid bills or advances on the Opening balances page; their total then shows against 3900 Opening balances clearing.`,
    );
  }
}

/**
 * Posts the balances carried over from the old books as one journal voucher on
 * the go-live date. Admin only, debit must equal credit, and it can be done once
 * (reverse it to enter them again).
 */
export async function postOpeningBalances(
  db: Db,
  input: { companyId: string; date: string; lines: VoucherLineInput[] },
  actor: Actor,
): Promise<{ id: string; number: string }> {
  requirePermission(actor, "settings.manage", "Only an Admin can enter opening balances.");

  return db.$transaction(async (tx) => {
    const existing = await tx.voucher.findFirst({
      where: {
        companyId: input.companyId,
        reference: OPENING_BALANCES_REFERENCE,
        status: "POSTED",
        reversedBy: { is: null },
      },
    });
    if (existing) {
      throw new LedgerError(
        "INVALID_INPUT",
        `Opening balances were already posted as ${existing.number}. Reverse that voucher to enter them again.`,
      );
    }

    const nonZero = cleanLines(input.lines).filter(
      (line) => toPaisa(line.debit) !== 0n || toPaisa(line.credit) !== 0n,
    );
    await checkOpeningAccounts(tx, input.companyId, nonZero.map((line) => line.accountId));
    const year = await findFiscalYear(tx, input.companyId, input.date);
    const { lines, total } = await checkLines(tx, input.companyId, "JOURNAL", nonZero);

    const voucher = await tx.voucher.create({
      data: {
        companyId: input.companyId,
        fiscalYearId: year.id,
        type: "JOURNAL",
        date: toDbDate(input.date),
        narration: "Opening balances brought forward from the previous books",
        reference: OPENING_BALANCES_REFERENCE,
        totalAmount: total,
        createdById: actor.id,
        lines: { create: lines.map((line, i) => ({ lineNo: i + 1, ...line })) },
      },
      include: { lines: { orderBy: { lineNo: "asc" } } },
    });

    return postInTransaction(tx, voucher, actor, { approved: false, allowInactive: false });
  });
}

/**
 * Creates and posts a voucher in one step inside the caller's transaction. Used by
 * documents that post themselves (sales invoices, receipts), which check permissions first.
 */
export async function createAndPostVoucherInTx(
  tx: Tx,
  input: {
    companyId: string;
    type: VoucherType;
    date: string;
    narration?: string | null;
    reference?: string | null;
    lines: VoucherLineInput[];
  },
  actor: Actor,
): Promise<{ id: string; number: string }> {
  const year = await findFiscalYear(tx, input.companyId, input.date);
  const { lines, total } = await checkLines(tx, input.companyId, input.type, cleanLines(input.lines));
  const voucher = await tx.voucher.create({
    data: {
      companyId: input.companyId,
      fiscalYearId: year.id,
      type: input.type,
      date: toDbDate(input.date),
      narration: clean(input.narration),
      reference: clean(input.reference),
      totalAmount: total,
      createdById: actor.id,
      lines: { create: lines.map((line, i) => ({ lineNo: i + 1, ...line })) },
    },
    include: { lines: { orderBy: { lineNo: "asc" } } },
  });
  return postInTransaction(tx, voucher, actor, { approved: false, allowInactive: false });
}
