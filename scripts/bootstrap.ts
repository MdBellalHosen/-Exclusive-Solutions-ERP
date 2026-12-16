/**
 * Runs on every Vercel production build, after the migrations, so a new online copy can be
 * signed into without running anything by hand:
 *
 * 1. If the company does not exist yet, it is created with the default chart of accounts
 *    and tax rates (the same as `npm run db:seed`). An existing company is left alone.
 * 2. If INITIAL_ADMIN_EMAIL and INITIAL_ADMIN_PASSWORD are set and no user has that email,
 *    that Admin is created. An existing user is left alone, unless INITIAL_ADMIN_RESET is 1:
 *    then their password is set to INITIAL_ADMIN_PASSWORD and they get the Admin role.
 *
 * With nothing set it only does step 1, so it is safe to leave in the build.
 */
import { PrismaClient } from "@prisma/client";
import { DEFAULT_COMPANY, DEFAULT_COMPANY_ID } from "../src/lib/company.ts";
import { toBusinessDate } from "../src/lib/fiscal-year.ts";
import { isLedgerError } from "../src/modules/ledger/errors.ts";
import { seedCompany } from "../src/modules/setup/seed-company.ts";
import { provisionUser } from "../src/modules/users/service.ts";

const prisma = new PrismaClient();

async function main() {
  if (!(await prisma.company.findUnique({ where: { id: DEFAULT_COMPANY_ID } }))) {
    const seeded = await seedCompany(prisma, { ...DEFAULT_COMPANY, businessDate: toBusinessDate() });
    console.log(`Bootstrap: created ${seeded.company.name} with ${seeded.accountCount} accounts.`);
  }

  const email = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.INITIAL_ADMIN_PASSWORD;
  if (!email || !password) {
    console.log("Bootstrap: INITIAL_ADMIN_EMAIL / INITIAL_ADMIN_PASSWORD not set, no Admin created.");
    return;
  }
  const exists = await prisma.user.findUnique({ where: { email } });
  if (exists && process.env.INITIAL_ADMIN_RESET !== "1") {
    console.log(`Bootstrap: ${email} already exists, left unchanged (set INITIAL_ADMIN_RESET=1 to reset the password).`);
    return;
  }
  await provisionUser(prisma, {
    companyId: DEFAULT_COMPANY_ID,
    email,
    name: exists?.name ?? process.env.INITIAL_ADMIN_NAME ?? "Admin",
    role: "ADMIN",
    password,
  });
  console.log(`Bootstrap: Admin ${email} ${exists ? "password reset" : "created"}.`);
}

main()
  .catch((error) => {
    console.error(isLedgerError(error) ? `Bootstrap error: ${error.message}` : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
