/**
 * Bank reconciliation (PRD BNK-3): import the bank's statement, match its lines to the bank
 * account's ledger entries (automatically on amount, date and reference, or by hand), book bank
 * charges and interest the books do not have yet, and complete the reconciliation statement.
 *
 * Money into the account is a deposit on the statement and a debit in our books; money out is a
 * withdrawal on the statement and a credit in our books.
 */
import { parseBankStatement } from "../../lib/bank-csv.ts";
import { fromDbDate, toDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can } from "../../lib/permissions.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import type { Actor, Db, Tx } from "../ledger/types.ts";
import { createAndPostVoucherInTx } from "../ledger/vouchers.ts";

/** How many days apart a bank line and a book entry may be and still match automatically. */
export const MATCH_WINDOW_DAYS = 5;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const paisa = (value: { toString(): string } | null | undefined) => toPaisa(value?.toString() ?? "0");

function requireReconciling(actor: Actor) {
  if (!can(actor.roles, "banking.reconcile")) throw new LedgerError("NOT_ALLOWED", "Your role cannot reconcile bank accounts.");
}

async function bankAccount(db: Db | Tx, companyId: string, accountId: string) {
  const account = await db.account.findFirst({ where: { id: accountId, companyId } });
  if (!account?.isBank || account.isGroup) throw new LedgerError("INVALID_INPUT", "Choose one of our bank accounts.");
  return account;
}

function daysApart(a: Date, b: Date): number {
  return Math.abs(Math.round((a.getTime() - b.getTime()) / 86_400_000));
}

/** Adds a statement's lines to an account, skipping lines already imported. */
export async function importStatement(db: Db, companyId: string, accountId: string, csv: string, actor: Actor) {
  requireReconciling(actor);
  const parsed = parseBankStatement(csv);
  if (parsed.rows.length === 0) {
    throw new LedgerError("INVALID_INPUT", parsed.errors[0] ?? "The file has no statement lines.");
  }
  return db.$transaction(async (tx) => {
    await bankAccount(tx, companyId, accountId);
    const dates = parsed.rows.map((r) => r.date).sort();
    const existing = await tx.bankStatementLine.findMany({
      where: { accountId, date: { gte: toDbDate(dates[0]), lte: toDbDate(dates[dates.length - 1]) } },
    });
    const key = (date: string, description: string, reference: string | null, out: bigint, into: bigint) =>
      [date, description.trim().toLowerCase(), (reference ?? "").trim().toLowerCase(), out, into].join("|");
    const seen = new Map<string, number>();
    for (const line of existing) {
      const k = key(fromDbDate(line.date), line.description, line.reference, paisa(line.debit), paisa(line.credit));
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }

    // Two identical lines on one day are both kept: only as many as were already imported are skipped.
    const fresh = parsed.rows.filter((row) => {
      const k = key(row.date, row.description, row.reference, toPaisa(row.withdrawal), toPaisa(row.deposit));
      const count = seen.get(k) ?? 0;
      if (count > 0) {
        seen.set(k, count - 1);
        return false;
      }
      return true;
    });
    if (fresh.length) {
      await tx.bankStatementLine.createMany({
        data: fresh.map((row) => ({
          companyId,
          accountId,
          date: toDbDate(row.date),
          description: row.description.slice(0, 300),
          reference: row.reference?.slice(0, 60) ?? null,
          debit: row.withdrawal,
          credit: row.deposit,
          balance: row.balance,
        })),
      });
    }
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "CREATE",
      entity: "bank_statement",
      entityId: accountId,
      after: { imported: fresh.length, skipped: parsed.rows.length - fresh.length, unreadable: parsed.errors.length },
    });
    return { imported: fresh.length, skipped: parsed.rows.length - fresh.length, errors: parsed.errors };
  });
}

/** Unmatched book entries on the account, with what identifies them for matching. */
async function openEntries(db: Db | Tx, companyId: string, accountId: string, upTo?: Date) {
  return db.ledgerEntry.findMany({
    where: { companyId, accountId, statementMatch: null, ...(upTo ? { date: { lte: upTo } } : {}) },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    include: {
      voucher: { select: { id: true, number: true, reference: true, narration: true, cheques: { select: { chequeNo: true } } } },
      party: { select: { name: true } },
    },
  });
}

type OpenEntry = Awaited<ReturnType<typeof openEntries>>[number];

function referenceHit(text: string, entry: OpenEntry): boolean {
  const haystack = text.toLowerCase();
  const needles = [entry.voucher.number, entry.voucher.reference, ...entry.voucher.cheques.map((c) => c.chequeNo)]
    .filter((n): n is string => Boolean(n && n.trim().length >= 3))
    .map((n) => n.trim().toLowerCase());
  return needles.some((needle) => haystack.includes(needle));
}

/**
 * Matches unmatched bank lines to unmatched book entries of the same amount and direction within
 * a few days. A line matches only when one entry stands out: the only candidate, or the only one
 * whose voucher number, reference or cheque number appears on the bank line.
 */
export async function autoMatch(db: Db, companyId: string, accountId: string, actor: Actor): Promise<{ matched: number }> {
  requireReconciling(actor);
  return db.$transaction(async (tx) => {
    await bankAccount(tx, companyId, accountId);
    const lines = await tx.bankStatementLine.findMany({
      where: { accountId, matchedEntryId: null, reconciliationId: null },
      orderBy: [{ date: "asc" }],
    });
    const entries = await openEntries(tx, companyId, accountId);
    const taken = new Set<string>();
    let matched = 0;
    for (const line of lines) {
      const out = paisa(line.debit);
      const into = paisa(line.credit);
      const candidates = entries.filter(
        (e) =>
          !taken.has(e.id) &&
          daysApart(e.date, line.date) <= MATCH_WINDOW_DAYS &&
          (into > 0n ? paisa(e.debit) === into : paisa(e.credit) === out),
      );
      if (candidates.length === 0) continue;
      const text = `${line.description} ${line.reference ?? ""}`;
      const byReference = candidates.filter((e) => referenceHit(text, e));
      const pick = byReference.length === 1 ? byReference[0] : candidates.length === 1 ? candidates[0] : null;
      if (!pick) continue;
      taken.add(pick.id);
      await tx.bankStatementLine.update({ where: { id: line.id }, data: { matchedEntryId: pick.id } });
      matched += 1;
    }
    if (matched) {
      await writeAudit(tx, { companyId, userId: actor.id, action: "UPDATE", entity: "bank_statement", entityId: accountId, after: { autoMatched: matched } });
    }
    return { matched };
  });
}

/** Matches one bank line to one book entry by hand; the amounts must agree. */
export async function matchLine(db: Db, companyId: string, lineId: string, entryId: string, actor: Actor) {
  requireReconciling(actor);
  await db.$transaction(async (tx) => {
    const line = await tx.bankStatementLine.findUnique({ where: { id: lineId } });
    if (!line || line.companyId !== companyId) throw new LedgerError("NOT_FOUND", "Bank line not found.");
    if (line.reconciliationId) throw new LedgerError("INVALID_STATUS", "This bank line is in a completed reconciliation.");
    if (line.matchedEntryId) throw new LedgerError("INVALID_STATUS", "This bank line is already matched.");
    const entry = await tx.ledgerEntry.findUnique({ where: { id: entryId }, include: { statementMatch: { select: { id: true } } } });
    if (!entry || entry.companyId !== companyId || entry.accountId !== line.accountId) {
      throw new LedgerError("INVALID_INPUT", "Choose an entry of the same bank account.");
    }
    if (entry.statementMatch) throw new LedgerError("INVALID_STATUS", "That entry is already matched to another bank line.");
    const agrees = paisa(line.credit) > 0n ? paisa(entry.debit) === paisa(line.credit) : paisa(entry.credit) === paisa(line.debit);
    if (!agrees) throw new LedgerError("INVALID_INPUT", "The amounts do not agree: money in matches a debit, money out a credit, for the same amount.");
    await tx.bankStatementLine.update({ where: { id: lineId }, data: { matchedEntryId: entryId } });
    await writeAudit(tx, { companyId, userId: actor.id, action: "UPDATE", entity: "bank_statement_line", entityId: lineId, after: { matchedEntryId: entryId } });
  });
}

export async function unmatchLine(db: Db, companyId: string, lineId: string, actor: Actor) {
  requireReconciling(actor);
  await db.$transaction(async (tx) => {
    const line = await tx.bankStatementLine.findUnique({ where: { id: lineId } });
    if (!line || line.companyId !== companyId) throw new LedgerError("NOT_FOUND", "Bank line not found.");
    if (line.reconciliationId) throw new LedgerError("INVALID_STATUS", "This bank line is in a completed reconciliation.");
    await tx.bankStatementLine.update({ where: { id: lineId }, data: { matchedEntryId: null } });
    await writeAudit(tx, { companyId, userId: actor.id, action: "UPDATE", entity: "bank_statement_line", entityId: lineId, after: { matchedEntryId: null } });
  });
}

/**
 * Marks a book entry as already through the bank without a statement line, e.g. the opening
 * balance or items cleared before statements were imported. It gets a bank line of its own.
 */
export async function clearWithoutStatement(db: Db, companyId: string, entryId: string, actor: Actor) {
  requireReconciling(actor);
  await db.$transaction(async (tx) => {
    const entry = await tx.ledgerEntry.findUnique({ where: { id: entryId }, include: { statementMatch: { select: { id: true } }, voucher: { select: { number: true } } } });
    if (!entry || entry.companyId !== companyId) throw new LedgerError("NOT_FOUND", "Entry not found.");
    if (entry.statementMatch) throw new LedgerError("INVALID_STATUS", "That entry is already matched.");
    await bankAccount(tx, companyId, entry.accountId);
    await tx.bankStatementLine.create({
      data: {
        companyId,
        accountId: entry.accountId,
        date: entry.date,
        description: `Cleared before statements were imported (${entry.voucher.number ?? "voucher"})`,
        debit: entry.credit,
        credit: entry.debit,
        matchedEntryId: entry.id,
      },
    });
    await writeAudit(tx, { companyId, userId: actor.id, action: "UPDATE", entity: "ledger_entry", entityId: entryId, after: { clearedWithoutStatement: true } });
  });
}

/**
 * Books a bank line the books do not have yet, such as a bank charge, excise duty or interest,
 * and matches it: money out to an expense (default 6600), money in to income (default 4900).
 */
export async function bookBankLine(
  db: Db,
  companyId: string,
  lineId: string,
  input: { accountId?: string | null; narration?: string | null },
  actor: Actor,
): Promise<{ voucherId: string; number: string }> {
  requireReconciling(actor);
  return db.$transaction(async (tx) => {
    const line = await tx.bankStatementLine.findUnique({ where: { id: lineId } });
    if (!line || line.companyId !== companyId) throw new LedgerError("NOT_FOUND", "Bank line not found.");
    if (line.matchedEntryId || line.reconciliationId) throw new LedgerError("INVALID_STATUS", "This bank line is already matched.");
    const out = paisa(line.debit) > 0n;
    const amount = out ? paisa(line.debit) : paisa(line.credit);
    const other = input.accountId
      ? await tx.account.findFirst({ where: { id: input.accountId, companyId } })
      : await tx.account.findFirst({ where: { companyId, code: out ? "6600" : "4900" } });
    if (!other || other.isGroup || !other.active || other.isBank || other.isCash || other.isMobileWallet) {
      throw new LedgerError("INVALID_ACCOUNT", "Choose the expense or income account for this bank line.");
    }
    const narration = input.narration?.trim() || line.description;
    const voucher = await createAndPostVoucherInTx(
      tx,
      {
        companyId,
        type: out ? "PAYMENT" : "RECEIPT",
        date: fromDbDate(line.date),
        narration: `Per bank statement: ${narration}`,
        reference: line.reference,
        lines: out
          ? [
              { accountId: other.id, debit: fromPaisa(amount) },
              { accountId: line.accountId, credit: fromPaisa(amount) },
            ]
          : [
              { accountId: line.accountId, debit: fromPaisa(amount) },
              { accountId: other.id, credit: fromPaisa(amount) },
            ],
      },
      actor,
    );
    const entry = await tx.ledgerEntry.findFirstOrThrow({ where: { voucherId: voucher.id, accountId: line.accountId } });
    await tx.bankStatementLine.update({ where: { id: lineId }, data: { matchedEntryId: entry.id } });
    return { voucherId: voucher.id, number: voucher.number };
  });
}

/**
 * The reconciliation statement on a date:
 *   balance per bank statement
 *   + money in the books, not yet on the statement (deposits in transit)
 *   − money out in the books, not yet on the statement (cheques not yet presented)
 *   = balance per books, when every bank line up to the date is matched.
 * Bank lines not yet in the books are listed; they must be booked and matched first.
 */
export async function reconciliationView(db: Db, companyId: string, accountId: string, statementDate: string, statementBalance?: string | null) {
  if (!ISO_DATE.test(statementDate)) throw new LedgerError("INVALID_INPUT", "Choose the statement date.");
  const account = await bankAccount(db, companyId, accountId);
  const upTo = toDbDate(statementDate);

  const [book, lines, entries, last, history] = await Promise.all([
    db.ledgerEntry.aggregate({ where: { companyId, accountId, date: { lte: upTo } }, _sum: { debit: true, credit: true } }),
    db.bankStatementLine.findMany({
      where: { accountId, reconciliationId: null, date: { lte: upTo } },
      orderBy: [{ date: "asc" }, { importedAt: "asc" }],
      include: { matchedEntry: { include: { voucher: { select: { id: true, number: true } } } } },
    }),
    openEntries(db, companyId, accountId, upTo),
    db.bankStatementLine.findFirst({ where: { accountId, date: { lte: upTo }, balance: { not: null } }, orderBy: [{ date: "desc" }, { importedAt: "desc" }] }),
    db.reconciliation.findMany({ where: { accountId, status: "COMPLETED" }, orderBy: { statementDate: "desc" }, take: 12, include: { completedBy: { select: { name: true } } } }),
  ]);

  const bookBalance = paisa(book._sum.debit) - paisa(book._sum.credit);
  const bank = statementBalance?.trim() ? toPaisa(statementBalance.trim()) : last?.balance ? paisa(last.balance) : null;
  const inTransit = entries.filter((e) => paisa(e.debit) > 0n);
  const unpresented = entries.filter((e) => paisa(e.credit) > 0n);
  const inTransitTotal = inTransit.reduce((sum, e) => sum + paisa(e.debit), 0n);
  const unpresentedTotal = unpresented.reduce((sum, e) => sum + paisa(e.credit), 0n);
  const unmatched = lines.filter((l) => !l.matchedEntryId);
  const adjusted = bank === null ? null : bank + inTransitTotal - unpresentedTotal;

  const entryView = (e: OpenEntry) => ({
    id: e.id,
    date: fromDbDate(e.date),
    voucherId: e.voucher.id,
    number: e.voucher.number ?? "",
    party: e.party?.name ?? null,
    narration: e.voucher.narration ?? "",
    amount: fromPaisa(paisa(e.debit) > 0n ? paisa(e.debit) : paisa(e.credit)),
    direction: paisa(e.debit) > 0n ? ("IN" as const) : ("OUT" as const),
  });

  return {
    account: { id: account.id, code: account.code, name: account.name },
    statementDate,
    statementBalance: bank === null ? null : fromPaisa(bank),
    statementBalanceFromFile: !statementBalance?.trim() && Boolean(last?.balance),
    bookBalance: fromPaisa(bookBalance),
    inTransit: inTransit.map(entryView),
    inTransitTotal: fromPaisa(inTransitTotal),
    unpresented: unpresented.map(entryView),
    unpresentedTotal: fromPaisa(unpresentedTotal),
    adjustedBank: adjusted === null ? null : fromPaisa(adjusted),
    difference: adjusted === null ? null : fromPaisa(adjusted - bookBalance),
    matched: lines
      .filter((l) => l.matchedEntryId)
      .map((l) => ({
        id: l.id,
        date: fromDbDate(l.date),
        description: l.description,
        amount: fromPaisa(paisa(l.debit) > 0n ? paisa(l.debit) : paisa(l.credit)),
        direction: paisa(l.credit) > 0n ? ("IN" as const) : ("OUT" as const),
        voucher: l.matchedEntry?.voucher ?? null,
      })),
    unmatched: unmatched.map((l) => ({
      id: l.id,
      date: fromDbDate(l.date),
      description: l.description,
      reference: l.reference,
      amount: fromPaisa(paisa(l.debit) > 0n ? paisa(l.debit) : paisa(l.credit)),
      direction: paisa(l.credit) > 0n ? ("IN" as const) : ("OUT" as const),
      // Book entries of the same amount and direction, nearest date first, to match by hand.
      candidates: entries
        .filter((e) => (paisa(l.credit) > 0n ? paisa(e.debit) === paisa(l.credit) : paisa(e.credit) === paisa(l.debit)))
        .sort((a, b) => daysApart(a.date, l.date) - daysApart(b.date, l.date))
        .slice(0, 5)
        .map(entryView),
    })),
    history: history.map((r) => ({
      id: r.id,
      statementDate: fromDbDate(r.statementDate),
      statementBalance: r.statementBalance.toString(),
      bookBalance: r.bookBalance.toString(),
      completedBy: r.completedBy?.name ?? null,
    })),
  };
}

/**
 * Completes the reconciliation on a date: every bank line up to it is matched, and the bank
 * balance adjusted for items in transit equals the book balance. Matched lines are then locked.
 */
export async function completeReconciliation(
  db: Db,
  companyId: string,
  accountId: string,
  statementDate: string,
  statementBalance: string,
  actor: Actor,
): Promise<{ id: string }> {
  requireReconciling(actor);
  let balance: bigint;
  try {
    balance = toPaisa(statementBalance.trim());
  } catch {
    throw new LedgerError("INVALID_INPUT", "Enter the closing balance on the bank statement.");
  }
  const view = await reconciliationView(db, companyId, accountId, statementDate, fromPaisa(balance));
  if (view.unmatched.length > 0) {
    throw new LedgerError("INVALID_INPUT", `${view.unmatched.length} bank line(s) up to this date are not matched. Match or book them first.`);
  }
  if (view.difference !== "0.00") {
    throw new LedgerError("INVALID_INPUT", `The statement does not agree with the books: a difference of ${view.difference}. Check the closing balance and the matches.`);
  }
  return db.$transaction(async (tx) => {
    const done = await tx.reconciliation.create({
      data: {
        companyId,
        accountId,
        statementDate: toDbDate(statementDate),
        statementBalance: fromPaisa(balance),
        bookBalance: view.bookBalance,
        status: "COMPLETED",
        completedById: actor.id,
        completedAt: new Date(),
      },
    });
    await tx.bankStatementLine.updateMany({
      where: { accountId, reconciliationId: null, matchedEntryId: { not: null }, date: { lte: toDbDate(statementDate) } },
      data: { reconciliationId: done.id },
    });
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "CREATE",
      entity: "reconciliation",
      entityId: done.id,
      after: { statementDate, statementBalance: fromPaisa(balance), bookBalance: view.bookBalance },
    });
    return { id: done.id };
  });
}
