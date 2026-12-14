/**
 * Create a user (or reset their password) and give them a role.
 * There is no public sign-up, so this is how the first Admin is made.
 *
 *   npm run create-user -- --email md@example.com --name "Managing Director" --role ADMIN
 *
 * The password comes from the NEW_USER_PASSWORD environment variable or --password.
 * If neither is set, a strong temporary password is generated and printed once.
 * Run `npm run db:seed` first so the company exists.
 */
import { randomBytes } from "node:crypto";
import { parseArgs } from "node:util";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "better-auth/crypto";
import { DEFAULT_COMPANY_ID } from "../src/lib/company.ts";
import { ROLES, isRole, type RoleName } from "../src/lib/permissions.ts";

const MIN_PASSWORD_LENGTH = 10;

function fail(message: string): never {
  console.error(`Error: ${message}`);
  process.exit(1);
}

const { values } = parseArgs({
  options: {
    email: { type: "string" },
    name: { type: "string" },
    role: { type: "string", default: "ADMIN" },
    password: { type: "string" },
  },
});

function readInput(): { email: string; name: string; role: RoleName; password?: string } {
  const email = values.email?.trim().toLowerCase();
  const name = values.name?.trim();
  const role = values.role ?? "ADMIN";
  const password = values.password ?? process.env.NEW_USER_PASSWORD;

  if (!email || !email.includes("@")) fail("give a valid --email");
  if (!name) fail('give a --name, e.g. --name "Managing Director"');
  if (!isRole(role)) fail(`--role must be one of: ${ROLES.join(", ")}`);
  if (password !== undefined && password.length < MIN_PASSWORD_LENGTH) {
    fail(`the password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  return { email, name, role, password };
}

const { email, name, role, password: providedPassword } = readInput();
const password = providedPassword ?? randomBytes(12).toString("base64url");

const prisma = new PrismaClient();

async function main() {
  const company = await prisma.company.findUnique({ where: { id: DEFAULT_COMPANY_ID } });
  if (!company) fail("the company does not exist yet. Run `npm run db:seed` first.");

  const passwordHash = await hashPassword(password);

  const user = await prisma.$transaction(async (tx) => {
    const user = await tx.user.upsert({
      where: { email },
      update: { name, active: true },
      create: { email, name, emailVerified: true },
    });

    const login = await tx.authAccount.findFirst({
      where: { userId: user.id, providerId: "credential" },
    });
    if (login) {
      await tx.authAccount.update({ where: { id: login.id }, data: { password: passwordHash } });
    } else {
      await tx.authAccount.create({
        data: { userId: user.id, accountId: user.id, providerId: "credential", password: passwordHash },
      });
    }

    await tx.userRole.upsert({
      where: { userId_companyId_role: { userId: user.id, companyId: company.id, role } },
      update: {},
      create: { userId: user.id, companyId: company.id, role },
    });

    return user;
  });

  console.log(`User ready: ${user.name} <${user.email}>, role ${role}, company: ${company.name}`);
  if (providedPassword === undefined) {
    console.log(`Temporary password (shown once, ask them to keep it safe): ${password}`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
