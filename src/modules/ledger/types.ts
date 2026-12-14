import type { Prisma, PrismaClient } from "@prisma/client";
import type { RoleName } from "../../lib/permissions.ts";

export type Db = PrismaClient;
export type Tx = Prisma.TransactionClient;

/** Who is doing something, with their roles in the company. */
export type Actor = { id: string; roles: readonly RoleName[] };

/** Voucher types a person enters by hand. Sales and purchase vouchers come from invoices and bills. */
export const MANUAL_VOUCHER_TYPES = ["PAYMENT", "RECEIPT", "JOURNAL", "CONTRA"] as const;
export type ManualVoucherType = (typeof MANUAL_VOUCHER_TYPES)[number];

export type VoucherLineInput = {
  accountId: string;
  debit?: string | number | null;
  credit?: string | number | null;
  partyId?: string | null;
  projectId?: string | null;
  narration?: string | null;
  /** For a line in a foreign currency (a foreign supplier's payable): the currency, BDT per unit and the foreign amount. */
  currency?: string | null;
  fxRate?: string | null;
  foreignAmount?: string | null;
};

export type VoucherInput = {
  companyId: string;
  type: ManualVoucherType;
  /** "YYYY-MM-DD" */
  date: string;
  narration?: string | null;
  reference?: string | null;
  lines: VoucherLineInput[];
};
