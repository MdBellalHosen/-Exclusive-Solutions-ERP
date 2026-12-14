/**
 * Default data for a fresh database. Safe to run more than once: every record is upserted.
 *
 *   npm run db:seed
 *
 * Adds the company, the current fiscal year with its 12 months, the default
 * chart of accounts for a Bangladesh solar EPC (PRD COA-2) and starting tax rates.
 */
import { PrismaClient } from "@prisma/client";
import { DEFAULT_COMPANY_ID } from "../src/lib/company.ts";
import { toBusinessDate } from "../src/lib/fiscal-year.ts";
import { seedCompany } from "../src/modules/setup/seed-company.ts";

const prisma = new PrismaClient();

async function main() {
  const result = await seedCompany(prisma, {
    id: DEFAULT_COMPANY_ID,
    name: "Exclusive Solutions Ltd.",
    address:
      "1st Floor (North Side), House 533, Road 11, Baridhara DOHS, Dhaka Cantonment, Dhaka-1206",
    phone: "+880 1886-188595",
    email: "info@exclusivesolutionsltd.com",
    businessDate: toBusinessDate(),
  });

  console.log(
    `Seeded ${result.company.name}: fiscal year ${result.fiscalYear.label} (12 periods), ` +
      `${result.accountCount} accounts, ${result.taxRateCount} tax rates.`,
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
