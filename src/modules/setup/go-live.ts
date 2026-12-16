/**
 * The go-live gate (PRD delivery plan): "opening balances agree with the old books, and the accounts
 * team signs off after testing". A checklist worked out from the data, comparisons with the old
 * books' trial balance and party balances, and the sign-offs. The same comparisons serve the
 * parallel run, when the old and new books must agree month by month.
 */
import type { BooksCheckKind, Prisma } from "@prisma/client";
import {
  compareBalances,
  OLD_TRIAL_BALANCE_COLUMNS,
  PARTY_BALANCE_COLUMNS,
  readOldTrialBalance,
  readSignedAmount,
  type Balance,
  type ComparedRow,
} from "../../lib/books-compare.ts";
import { fromDbDate, toDbDate } from "../../lib/dates.ts";
import { readColumns } from "../../lib/import-templates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can, canViewVouchers } from "../../lib/permissions.ts";
import { LedgerError } from "../ledger/errors.ts";
import { SYSTEM_ACCOUNT_CODES } from "../ledger/system-accounts.ts";
import type { Actor, Db } from "../ledger/types.ts";
import { OPENING_BALANCES_REFERENCE, OPENING_DOCUMENT_REFERENCE } from "../ledger/vouchers.ts";
import { rateInEffect } from "./tax-rates.ts";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const paisa = (value: { toString(): string } | null | undefined) => toPaisa(value?.toString() ?? "0");
const nameKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");
const OPENING_REFERENCES = [OPENING_BALANCES_REFERENCE, OPENING_DOCUMENT_REFERENCE];

/** The go-live date: the date of the opening balances journal, once posted. */
export async function goLiveDate(db: Db, companyId: string): Promise<string | null> {
  const journal = await db.voucher.findFirst({
    where: { companyId, reference: OPENING_BALANCES_REFERENCE, status: "POSTED", reversedBy: { is: null } },
    select: { date: true },
  });
  return journal ? fromDbDate(journal.date) : null;
}

function entriesWhere(companyId: string, asOf: string, openingOnly: boolean): Prisma.LedgerEntryWhereInput {
  return {
    companyId,
    date: { lte: toDbDate(asOf) },
    ...(openingOnly ? { voucher: { reference: { in: OPENING_REFERENCES } } } : {}),
  };
}

/** This system's side of a comparison. Trial balance: debit positive. Customers: what they owe. Suppliers: what we owe. */
async function ourBalances(db: Db, companyId: string, kind: BooksCheckKind, asOf: string, openingOnly: boolean): Promise<{ balances: Balance[]; byName: Map<string, string> }> {
  const where = entriesWhere(companyId, asOf, openingOnly);
  if (kind === "TRIAL_BALANCE") {
    const [accounts, sums] = await Promise.all([
      db.account.findMany({ where: { companyId, isGroup: false }, select: { id: true, code: true, name: true } }),
      db.ledgerEntry.groupBy({ by: ["accountId"], where, _sum: { debit: true, credit: true } }),
    ]);
    const byId = new Map(accounts.map((a) => [a.id, a]));
    return {
      balances: sums.flatMap((s) => {
        const a = byId.get(s.accountId);
        return a ? [{ key: a.code, label: `${a.code} ${a.name}`, balance: paisa(s._sum.debit) - paisa(s._sum.credit) }] : [];
      }),
      byName: new Map(accounts.map((a) => [nameKey(a.name), a.code])),
    };
  }
  const c = SYSTEM_ACCOUNT_CODES;
  const codes = kind === "CUSTOMERS" ? [c.receivable, c.retention, c.customerAdvances] : [c.payable, c.supplierAdvances, c.lcMargin];
  const [parties, sums] = await Promise.all([
    db.party.findMany({ where: { companyId, ...(kind === "CUSTOMERS" ? { isCustomer: true } : { isSupplier: true }) }, select: { id: true, name: true } }),
    db.ledgerEntry.groupBy({ by: ["partyId"], where: { ...where, partyId: { not: null }, account: { code: { in: codes } } }, _sum: { debit: true, credit: true } }),
  ]);
  const byId = new Map(parties.map((p) => [p.id, p]));
  const sign = kind === "CUSTOMERS" ? 1n : -1n;
  return {
    balances: sums.flatMap((s) => {
      const p = s.partyId ? byId.get(s.partyId) : undefined;
      return p ? [{ key: nameKey(p.name), label: p.name, balance: sign * (paisa(s._sum.debit) - paisa(s._sum.credit)) }] : [];
    }),
    byName: new Map(),
  };
}

export type CheckResult = {
  rows: ComparedRow[];
  oldTotal: string;
  oursTotal: string;
  problems: { line: number; message: string }[];
};

/**
 * Compares a CSV from the old system with this system on `asOf`, and keeps the result.
 * With `openingOnly`, only the opening balances count, so other postings on the go-live day do not interfere.
 */
export async function compareWithOldBooks(
  db: Db,
  input: { companyId: string; kind: BooksCheckKind; asOf: string; openingOnly: boolean; fileName?: string | null; text: string },
  actor: Actor,
): Promise<{ id: string; matched: number; differences: number; result: CheckResult }> {
  if (!canViewVouchers(actor.roles)) throw new LedgerError("NOT_ALLOWED", "Your role cannot compare the books.");
  if (!ISO.test(input.asOf)) throw new LedgerError("INVALID_INPUT", "Choose the date of the old figures.");
  const trial = input.kind === "TRIAL_BALANCE";
  const { rows, missing } = readColumns(trial ? OLD_TRIAL_BALANCE_COLUMNS : PARTY_BALANCE_COLUMNS, input.text);
  if (missing.length) throw new LedgerError("INVALID_INPUT", `The file has no ${missing.join(", ")} column.`);
  if (rows.length === 0) throw new LedgerError("INVALID_INPUT", "The file has no rows under its header.");
  if (trial && rows.every((r) => !r.values.code && !r.values.name)) throw new LedgerError("INVALID_INPUT", "The file needs an account Code or Account name column.");
  if (trial && rows.every((r) => !r.values.debit && !r.values.credit && !r.values.balance)) {
    throw new LedgerError("INVALID_INPUT", "The file needs Debit and Credit columns, or a Balance column.");
  }

  const ours = await ourBalances(db, input.companyId, input.kind, input.asOf, input.openingOnly);
  const old: Balance[] = [];
  const problems: { line: number; message: string }[] = [];
  const add = (b: Balance) => {
    const same = old.find((o) => o.key === b.key);
    if (same) same.balance += b.balance;
    else old.push(b);
  };
  if (trial) {
    const read = readOldTrialBalance(rows);
    problems.push(...read.problems);
    for (const b of read.balances) {
      // Match by code; failing that, by account name.
      const code = b.code && ours.balances.some((o) => o.key === b.code) ? b.code : ours.byName.get(nameKey(b.name)) ?? (b.code || `name:${nameKey(b.name)}`);
      add({ key: code, label: b.code ? `${b.code} ${b.name}`.trim() : b.name, balance: b.balance });
    }
  } else {
    for (const row of rows) {
      const amount = row.values.balance ? readSignedAmount(row.values.balance) : 0n;
      if (!row.values.name) problems.push({ line: row.line, message: "No name." });
      else if (amount === null) problems.push({ line: row.line, message: `The balance for ${row.values.name} is not a number.` });
      else add({ key: nameKey(row.values.name), label: row.values.name, balance: amount });
    }
  }

  const compared = compareBalances(old, ours.balances);
  const result: CheckResult = { rows: compared.rows, oldTotal: compared.oldTotal, oursTotal: compared.oursTotal, problems };
  const differences = compared.differences + problems.length;
  const saved = await db.booksCheck.create({
    data: {
      companyId: input.companyId,
      kind: input.kind,
      asOf: toDbDate(input.asOf),
      openingOnly: input.openingOnly,
      fileName: input.fileName?.slice(0, 200) ?? null,
      matched: compared.matched,
      differences,
      result: result as unknown as Prisma.InputJsonValue,
      createdById: actor.id,
    },
  });
  return { id: saved.id, matched: compared.matched, differences, result };
}

export async function listBooksChecks(db: Db, companyId: string, take = 20) {
  return db.booksCheck.findMany({
    where: { companyId },
    orderBy: { createdAt: "desc" },
    take,
    select: { id: true, kind: true, asOf: true, openingOnly: true, fileName: true, matched: true, differences: true, createdAt: true, createdBy: { select: { name: true } } },
  });
}

export async function getBooksCheck(db: Db, companyId: string, id: string) {
  const check = await db.booksCheck.findFirst({ where: { id, companyId }, include: { createdBy: { select: { name: true } } } });
  return check ? { ...check, result: check.result as unknown as CheckResult } : null;
}

export type ChecklistItem = { key: string; label: string; ok: boolean; required: boolean; detail: string; href: string };

/** Everything that must be true before the old books are switched off, worked out from the data. */
export async function goLiveChecklist(db: Db, companyId: string) {
  const date = await goLiveDate(db, companyId);
  const c = SYSTEM_ACCOUNT_CODES;
  const [company, roles, banks, clearing, openPeriods, lastOpening, checks, signoffs, vat] = await Promise.all([
    db.company.findUniqueOrThrow({ where: { id: companyId }, select: { name: true, bin: true, address: true } }),
    db.userRole.findMany({ where: { companyId, user: { active: true } }, select: { role: true, user: { select: { id: true, name: true, twoFactorEnabled: true } } } }),
    db.account.count({ where: { companyId, isBank: true, isGroup: false, active: true } }),
    db.ledgerEntry.aggregate({ where: { companyId, account: { code: c.openingClearing } }, _sum: { debit: true, credit: true } }),
    date ? db.fiscalPeriod.findMany({ where: { companyId, endDate: { lt: toDbDate(date) }, status: "OPEN" }, select: { label: true }, orderBy: { startDate: "asc" } }) : Promise.resolve([]),
    db.voucher.findFirst({ where: { companyId, reference: { in: OPENING_REFERENCES } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }),
    date
      ? db.booksCheck.findMany({ where: { companyId, asOf: toDbDate(date), openingOnly: true }, orderBy: { createdAt: "desc" }, select: { kind: true, differences: true, createdAt: true } })
      : Promise.resolve([]),
    db.goLiveSignoff.findMany({ where: { companyId }, orderBy: { createdAt: "asc" }, select: { createdAt: true, note: true, user: { select: { id: true, name: true } } } }),
    date ? rateInEffect(db, companyId, "VAT-STD", date) : Promise.resolve(null),
  ]);

  const admins = roles.filter((r) => r.role === "ADMIN");
  const accountants = roles.filter((r) => r.role === "ACCOUNTANT");
  const without2fa = [...new Set([...admins, ...accountants].filter((r) => !r.user.twoFactorEnabled).map((r) => r.user.name))];
  const clearingBalance = paisa(clearing._sum.debit) - paisa(clearing._sum.credit);
  // A comparison counts only if made after the last opening entry, so later changes need a fresh one.
  const latest = (kind: BooksCheckKind) => {
    const check = checks.find((ch) => ch.kind === kind);
    if (!check) return { ok: false, detail: "Not compared yet." };
    if (lastOpening && check.createdAt < lastOpening.createdAt) return { ok: false, detail: "Opening balances changed after the last comparison. Compare again." };
    return check.differences === 0 ? { ok: true, detail: "Agrees with the old books." } : { ok: false, detail: `${check.differences} differences in the last comparison.` };
  };
  const signers = new Set(signoffs.map((s) => s.user.id));
  const signedRoles = roles.filter((r) => signers.has(r.user.id)).map((r) => r.role);

  const items: ChecklistItem[] = [
    {
      key: "company",
      label: "Company details for Mushak 6.3",
      ok: Boolean(company.name && company.bin && company.address),
      required: true,
      detail: company.bin && company.address ? `${company.name}, BIN ${company.bin}` : "Enter the BIN and address.",
      href: "/settings/company",
    },
    {
      key: "users",
      label: "Users, roles and two-step sign-in",
      ok: admins.length > 0 && accountants.length > 0 && without2fa.length === 0,
      required: true,
      detail:
        admins.length === 0 || accountants.length === 0
          ? "Give at least one person the Admin role and one the Accountant role."
          : without2fa.length
            ? `Two-step sign-in not set up yet: ${without2fa.join(", ")}.`
            : `${admins.length} Admin, ${accountants.length} Accountant, all with two-step sign-in.`,
      href: "/settings/users",
    },
    {
      key: "banks",
      label: "Bank accounts set up",
      ok: banks > 0,
      required: true,
      detail: banks > 0 ? `${banks} bank account${banks === 1 ? "" : "s"}.` : "Add each bank account the company uses.",
      href: "/banking",
    },
    {
      key: "opening",
      label: "Opening balances posted",
      ok: date !== null,
      required: true,
      detail: date ? `Go-live date ${date}.` : "Enter the unpaid invoices, bills and advances, then the account balances.",
      href: "/settings/opening-balances",
    },
    {
      key: "clearing",
      label: "Opening balances clearing at zero",
      ok: date !== null && clearingBalance === 0n,
      required: true,
      detail: clearingBalance === 0n ? "3900 is at zero." : `3900 stands at ${fromPaisa(clearingBalance)}: the documents and the account balances do not match.`,
      href: "/settings/opening-balances",
    },
    {
      key: "vat",
      label: "Standard VAT rate in effect on the go-live date",
      ok: vat !== null,
      required: true,
      detail: vat ? `VAT-STD ${vat.rate.toString()}%.` : date ? "No VAT-STD rate in effect on the go-live date." : "Waiting for the go-live date.",
      href: "/settings/tax-rates",
    },
    {
      key: "periods",
      label: "Months before go-live locked",
      ok: date !== null && openPeriods.length === 0,
      required: true,
      detail: openPeriods.length ? `Still open: ${openPeriods.map((p) => p.label).join(", ")}.` : date ? "Nothing can be posted before the go-live date." : "Waiting for the go-live date.",
      href: "/settings/periods",
    },
    { key: "trial-balance", label: "Opening trial balance agrees with the old books", required: true, href: "/go-live/compare?kind=TRIAL_BALANCE", ...latest("TRIAL_BALANCE") },
    { key: "customers", label: "What each customer owes agrees with the old books", required: false, href: "/go-live/compare?kind=CUSTOMERS", ...latest("CUSTOMERS") },
    { key: "suppliers", label: "What we owe each supplier agrees with the old books", required: false, href: "/go-live/compare?kind=SUPPLIERS", ...latest("SUPPLIERS") },
  ];
  const ready = items.every((i) => i.ok || !i.required);
  items.push({
    key: "signoff",
    label: "Accounts team sign-off",
    ok: signedRoles.includes("ACCOUNTANT") && signedRoles.includes("ADMIN"),
    required: true,
    detail: signoffs.length ? `Signed by ${signoffs.map((s) => s.user.name).join(", ")}.` : "An Accountant and an Admin sign once everything above is ticked.",
    href: "/go-live#sign-off",
  });
  return { date, items, readyToSign: ready, live: items.every((i) => i.ok || !i.required), signoffs };
}

/** The signer confirms the system is ready to replace the old books. Only when every required check passes. */
export async function signOffGoLive(db: Db, companyId: string, note: string | null, actor: Actor): Promise<void> {
  if (!can(actor.roles, "documents.post")) throw new LedgerError("NOT_ALLOWED", "An Accountant or Admin signs off.");
  const checklist = await goLiveChecklist(db, companyId);
  if (!checklist.readyToSign) {
    const open = checklist.items.filter((i) => i.required && !i.ok && i.key !== "signoff").map((i) => i.label);
    throw new LedgerError("INVALID_INPUT", `Not ready yet: ${open.join("; ")}.`);
  }
  await db.goLiveSignoff.upsert({
    where: { companyId_userId: { companyId, userId: actor.id } },
    update: { note: note?.trim().slice(0, 300) || null, createdAt: new Date() },
    create: { companyId, userId: actor.id, note: note?.trim().slice(0, 300) || null },
  });
}
