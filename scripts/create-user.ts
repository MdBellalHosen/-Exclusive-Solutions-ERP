/**
 * Create a user (or reset their password) and give them a role.
 * There is no public sign-up, so this is how the first Admin is made; after that,
 * Admins can manage people under Settings → Users & roles.
 *
 *   npm run create-user -- --email md@example.com --name "Managing Director" --role ADMIN
 *
 * The password comes from the NEW_USER_PASSWORD environment variable or --password.
 * If neither is set, a strong temporary password is generated and printed once.
 * Run `npm run db:seed` first so the company exists.
 */
import { parseArgs } from "node:util";
import { PrismaClient } from "@prisma/client";
import { DEFAULT_COMPANY_ID } from "../src/lib/company.ts";
import { ROLES, isRole } from "../src/lib/permissions.ts";
import { isLedgerError } from "../src/modules/ledger/errors.ts";
import { provisionUser } from "../src/modules/users/service.ts";

const { values } = parseArgs({
  options: {
    email: { type: "string" },
    name: { type: "string" },
    role: { type: "string", default: "ADMIN" },
    password: { type: "string" },
  },
});

const role = values.role ?? "ADMIN";
if (!isRole(role)) {
  console.error(`Error: --role must be one of: ${ROLES.join(", ")}`);
  process.exit(1);
}

const prisma = new PrismaClient();

async function main() {
  const result = await provisionUser(prisma, {
    companyId: DEFAULT_COMPANY_ID,
    email: values.email ?? "",
    name: values.name ?? "",
    role: isRole(role) ? role : "ADMIN",
    password: values.password ?? process.env.NEW_USER_PASSWORD,
  });

  console.log(
    `User ready: ${result.user.name} <${result.user.email}>, role ${role}, company: ${result.company.name}`,
  );
  if (result.generated) {
    console.log(`Temporary password (shown once, ask them to keep it safe): ${result.password}`);
  }
}

main()
  .catch((error) => {
    console.error(isLedgerError(error) ? `Error: ${error.message}` : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
