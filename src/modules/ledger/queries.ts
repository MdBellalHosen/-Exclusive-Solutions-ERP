/** Read-only queries for the voucher screens. */
import type { VoucherStatus } from "@prisma/client";
import { SYSTEM_ACCOUNT_CODES } from "./system-accounts.ts";
import type { Db } from "./types.ts";

export async function listVouchers(
  db: Db,
  companyId: string,
  filter: { status?: VoucherStatus; take?: number } = {},
) {
  return db.voucher.findMany({
    where: { companyId, ...(filter.status ? { status: filter.status } : {}) },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: filter.take ?? 100,
    select: {
      id: true,
      number: true,
      date: true,
      type: true,
      status: true,
      narration: true,
      totalAmount: true,
      createdBy: { select: { name: true } },
    },
  });
}

export async function countVouchersByStatus(db: Db, companyId: string) {
  const rows = await db.voucher.groupBy({
    by: ["status"],
    where: { companyId },
    _count: { _all: true },
  });
  return Object.fromEntries(rows.map((row) => [row.status, row._count._all])) as Partial<
    Record<VoucherStatus, number>
  >;
}

export async function getVoucher(db: Db, companyId: string, id: string) {
  return db.voucher.findFirst({
    where: { id, companyId },
    include: {
      lines: {
        orderBy: { lineNo: "asc" },
        include: {
          account: { select: { code: true, name: true } },
          party: { select: { name: true } },
          project: { select: { code: true, name: true } },
        },
      },
      createdBy: { select: { name: true } },
      submittedBy: { select: { name: true } },
      approvedBy: { select: { name: true } },
      reversalOf: { select: { id: true, number: true } },
      reversedBy: { select: { id: true, number: true } },
      allocations: {
        include: {
          invoice: { select: { id: true, number: true } },
          bill: { select: { id: true, number: true, currency: true } },
        },
      },
      vdsCertificate: { select: { id: true, number: true } },
    },
  });
}

/** Active accounts that take postings, in code order. */
export async function postingAccounts(db: Db, companyId: string) {
  const accounts = await db.account.findMany({
    where: { companyId, isGroup: false, active: true },
    orderBy: { code: "asc" },
    select: {
      id: true,
      code: true,
      name: true,
      type: true,
      isCash: true,
      isBank: true,
      isMobileWallet: true,
      isReceivable: true,
      isPayable: true,
    },
  });
  const advances: string[] = [SYSTEM_ACCOUNT_CODES.customerAdvances, SYSTEM_ACCOUNT_CODES.supplierAdvances, SYSTEM_ACCOUNT_CODES.staffAdvances];
  return accounts.map((account) => ({
    id: account.id,
    code: account.code,
    name: account.name,
    type: account.type,
    isMoney: account.isCash || account.isBank || account.isMobileWallet,
    /** Kept per customer, supplier or employee, so opening balances come in as documents. */
    partyKept: account.isReceivable || account.isPayable || advances.includes(account.code),
  }));
}

export async function partyOptions(db: Db, companyId: string) {
  return db.party.findMany({
    where: { companyId, active: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
}

export async function projectOptions(db: Db, companyId: string) {
  return db.project.findMany({
    where: { companyId, status: { notIn: ["CLOSED", "CANCELLED"] } },
    orderBy: { code: "asc" },
    select: { id: true, code: true, name: true },
  });
}
