/**
 * Creates (or tops up) a company's starting data: the fiscal year for a date with
 * its 12 periods, the default chart of accounts and starting tax rates.
 * Every step is an upsert, so it is safe to run again. Used by prisma/seed.ts
 * and by the database tests.
 */
import type { PrismaClient } from "@prisma/client";
import {
  DEFAULT_CHART_OF_ACCOUNTS,
  type AccountFlag,
  type AccountNode,
  type AccountTypeName,
} from "../../lib/chart-of-accounts.ts";
import { fiscalPeriods, fiscalYearFor, type FiscalYear } from "../../lib/fiscal-year.ts";
import { toDbDate } from "../../lib/dates.ts";

type Db = Pick<PrismaClient, "company" | "fiscalYear" | "fiscalPeriod" | "account" | "taxRate">;

/**
 * Starting tax rates. Confirm each with the company's VAT consultant before go-live;
 * rates change by notification, so add a new row with a new effective date rather than editing.
 */
export const STARTING_TAX_RATES = [
  { code: "VAT-STD", name: "VAT standard rate", kind: "VAT", rate: "15" },
  { code: "VAT-ZERO", name: "VAT zero-rated", kind: "VAT", rate: "0" },
  { code: "VAT-EXEMPT", name: "VAT exempt", kind: "VAT", rate: "0" },
  { code: "VDS-S004", name: "VDS: construction contractor (S004.00)", kind: "VDS", rate: "10" },
] as const;

/** Creates the fiscal year that contains `fiscalYear` and its 12 monthly periods, if missing. */
export async function ensureFiscalYear(db: Db, companyId: string, fiscalYear: FiscalYear) {
  const year = await db.fiscalYear.upsert({
    where: { companyId_code: { companyId, code: fiscalYear.code } },
    update: {},
    create: {
      companyId,
      label: fiscalYear.label,
      code: fiscalYear.code,
      startDate: toDbDate(fiscalYear.startDate),
      endDate: toDbDate(fiscalYear.endDate),
    },
  });

  for (const period of fiscalPeriods(fiscalYear)) {
    await db.fiscalPeriod.upsert({
      where: { fiscalYearId_periodNo: { fiscalYearId: year.id, periodNo: period.index } },
      update: {},
      create: {
        companyId,
        fiscalYearId: year.id,
        periodNo: period.index,
        label: period.label,
        startDate: toDbDate(period.startDate),
        endDate: toDbDate(period.endDate),
      },
    });
  }

  return year;
}

async function upsertAccountTree(
  db: Db,
  companyId: string,
  node: AccountNode,
  type: AccountTypeName,
  parentId: string | null,
) {
  const has = (flag: AccountFlag) => node.flags?.includes(flag) ?? false;
  const data = {
    name: node.name,
    type,
    parentId,
    isGroup: Boolean(node.children?.length),
    isCash: has("isCash"),
    isBank: has("isBank"),
    isMobileWallet: has("isMobileWallet"),
    isReceivable: has("isReceivable"),
    isPayable: has("isPayable"),
    isTax: has("isTax"),
    costHead: node.costHead ?? null,
  };

  const account = await db.account.upsert({
    where: { companyId_code: { companyId, code: node.code } },
    // Never overwrite names or flags an Admin has changed: only fill in what is missing.
    update: {},
    create: { companyId, code: node.code, ...data },
  });

  for (const child of node.children ?? []) {
    await upsertAccountTree(db, companyId, child, type, account.id);
  }
}

export type SeedCompanyInput = {
  id: string;
  name: string;
  address?: string;
  phone?: string;
  email?: string;
  /** Today's business date, "YYYY-MM-DD"; decides which fiscal year is created. */
  businessDate: string;
};

export async function seedCompany(db: Db, input: SeedCompanyInput) {
  const company = await db.company.upsert({
    where: { id: input.id },
    update: {},
    create: {
      id: input.id,
      name: input.name,
      address: input.address,
      phone: input.phone,
      email: input.email,
    },
  });

  const fy = fiscalYearFor(input.businessDate, company.fiscalYearStartMonth);
  const fiscalYear = await ensureFiscalYear(db, company.id, fy);

  for (const root of DEFAULT_CHART_OF_ACCOUNTS) {
    await upsertAccountTree(db, company.id, root, root.type, null);
  }

  for (const tax of STARTING_TAX_RATES) {
    const effectiveFrom = toDbDate(fy.startDate);
    await db.taxRate.upsert({
      where: { companyId_code_effectiveFrom: { companyId: company.id, code: tax.code, effectiveFrom } },
      update: {},
      create: { companyId: company.id, effectiveFrom, ...tax },
    });
  }

  const accountCount = await db.account.count({ where: { companyId: company.id } });
  return { company, fiscalYear, accountCount, taxRateCount: STARTING_TAX_RATES.length };
}
