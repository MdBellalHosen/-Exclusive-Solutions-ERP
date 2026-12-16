/**
 * Fill empty books with about six months of demo data, to try the ERP out or show it.
 *
 *   npm run db:seed
 *   npm run seed:demo -- --confirm [--password "a password for the demo users"]
 *
 * Use a database kept for demos (for example a separate Neon branch), never one with real books:
 * ledger entries cannot be deleted, so the demo data cannot be taken out again. It refuses to run
 * on books that already have vouchers or parties.
 *
 * Six demo users are made, one per role, all with the same password (printed at the end).
 * The Admin and the Accountant are asked to set up two-factor sign-in the first time.
 */
import { parseArgs } from "node:util";
import { PrismaClient } from "@prisma/client";
import { DEFAULT_COMPANY_ID } from "../src/lib/company.ts";
import { toBusinessDate } from "../src/lib/fiscal-year.ts";
import { isLedgerError } from "../src/modules/ledger/errors.ts";
import { seedDemo } from "../src/modules/setup/demo-data.ts";
import { generateTemporaryPassword } from "../src/modules/users/service.ts";

const { values } = parseArgs({
  options: {
    confirm: { type: "boolean", default: false },
    password: { type: "string" },
    domain: { type: "string" },
  },
});

if (!values.confirm) {
  console.error(
    "This adds demo customers, invoices, bills and vouchers that can never be deleted.\n" +
      "Run it only on a database kept for demos, then add --confirm:\n\n  npm run seed:demo -- --confirm\n",
  );
  process.exit(1);
}

const prisma = new PrismaClient();

async function main() {
  const password = values.password ?? process.env.DEMO_PASSWORD ?? generateTemporaryPassword();
  const started = Date.now();
  const result = await seedDemo(prisma, { companyId: DEFAULT_COMPANY_ID, today: toBusinessDate(), password, emailDomain: values.domain });
  console.log(`Demo data added in ${Math.round((Date.now() - started) / 1000)} s, from ${result.goLive}: ${result.vouchers} vouchers, ${result.invoices} invoices, ${result.bills} bills.`);
  console.log("\nDemo users (same password for all):");
  for (const user of result.users) console.log(`  ${user.role.padEnd(18)} ${user.email.padEnd(24)} ${user.name}`);
  console.log(`\nPassword: ${password}`);
}

main()
  .catch((error) => {
    console.error(isLedgerError(error) ? `Error: ${error.message}` : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
