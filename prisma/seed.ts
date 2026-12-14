/**
 * Default data for a fresh database. Safe to run more than once: every record is upserted.
 *
 *   npm run db:seed
 *
 * Adds the company, the current fiscal year with its 12 months, the default
 * chart of accounts for a Bangladesh solar EPC (PRD COA-2) and starting tax rates.
 */
import { PrismaClient, TaxKind } from "@prisma/client";
import {
  DEFAULT_CHART_OF_ACCOUNTS,
  type AccountFlag,
  type AccountNode,
  type AccountTypeName,
} from "../src/lib/chart-of-accounts.ts";
import { DEFAULT_COMPANY_ID } from "../src/lib/company.ts";
import { fiscalPeriods, fiscalYearFor, toBusinessDate } from "../src/lib/fiscal-year.ts";

const prisma = new PrismaClient();

const COMPANY_ID = DEFAULT_COMPANY_ID;

/**
 * Starting tax rates. Confirm each with the company's VAT consultant before go-live;
 * rates change by notification, so add a new row with a new effective date rather than editing.
 */
const TAX_RATES = [
  { code: "VAT-STD", name: "VAT standard rate", kind: TaxKind.VAT, rate: "15" },
  { code: "VAT-ZERO", name: "VAT zero-rated", kind: TaxKind.VAT, rate: "0" },
  { code: "VAT-EXEMPT", name: "VAT exempt", kind: TaxKind.VAT, rate: "0" },
  { code: "VDS-S004", name: "VDS: construction contractor (S004.00)", kind: TaxKind.VDS, rate: "10" },
];

function toDbDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`);
}

async function seedAccounts(node: AccountNode, type: AccountTypeName, parentId: string | null) {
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
  };

  const account = await prisma.account.upsert({
    where: { companyId_code: { companyId: COMPANY_ID, code: node.code } },
    update: data,
    create: { companyId: COMPANY_ID, code: node.code, ...data },
  });

  for (const child of node.children ?? []) {
    await seedAccounts(child, type, account.id);
  }
}

async function main() {
  const company = await prisma.company.upsert({
    where: { id: COMPANY_ID },
    update: {},
    create: {
      id: COMPANY_ID,
      name: "Exclusive Solutions Ltd.",
      address:
        "1st Floor (North Side), House 533, Road 11, Baridhara DOHS, Dhaka Cantonment, Dhaka-1206",
      phone: "+880 1886-188595",
      email: "info@exclusivesolutionsltd.com",
    },
  });

  const fy = fiscalYearFor(toBusinessDate(), company.fiscalYearStartMonth);
  const fiscalYear = await prisma.fiscalYear.upsert({
    where: { companyId_code: { companyId: COMPANY_ID, code: fy.code } },
    update: {},
    create: {
      companyId: COMPANY_ID,
      label: fy.label,
      code: fy.code,
      startDate: toDbDate(fy.startDate),
      endDate: toDbDate(fy.endDate),
    },
  });

  for (const period of fiscalPeriods(fy)) {
    await prisma.fiscalPeriod.upsert({
      where: { fiscalYearId_periodNo: { fiscalYearId: fiscalYear.id, periodNo: period.index } },
      update: {},
      create: {
        companyId: COMPANY_ID,
        fiscalYearId: fiscalYear.id,
        periodNo: period.index,
        label: period.label,
        startDate: toDbDate(period.startDate),
        endDate: toDbDate(period.endDate),
      },
    });
  }

  for (const root of DEFAULT_CHART_OF_ACCOUNTS) {
    await seedAccounts(root, root.type, null);
  }

  for (const tax of TAX_RATES) {
    const effectiveFrom = toDbDate(fy.startDate);
    await prisma.taxRate.upsert({
      where: {
        companyId_code_effectiveFrom: { companyId: COMPANY_ID, code: tax.code, effectiveFrom },
      },
      update: {},
      create: { companyId: COMPANY_ID, effectiveFrom, ...tax },
    });
  }

  const accountCount = await prisma.account.count({ where: { companyId: COMPANY_ID } });
  console.log(
    `Seeded ${company.name}: fiscal year ${fy.label} (12 periods), ${accountCount} accounts, ${TAX_RATES.length} tax rates.`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
