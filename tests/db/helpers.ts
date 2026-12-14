/**
 * Helpers for database tests. They run against TEST_DATABASE_URL, a throwaway
 * database with the migrations applied; never your real one, because ledger
 * entries cannot be deleted. Each test makes its own company, so tests never share data.
 */
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import type { RoleName } from "../../src/lib/permissions.ts";
import type { Actor } from "../../src/modules/ledger/types.ts";
import { seedCompany } from "../../src/modules/setup/seed-company.ts";

function testDatabaseUrl(): string {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error("Set TEST_DATABASE_URL to a throwaway database with migrations applied.");
  }
  if (url === process.env.DATABASE_URL) {
    throw new Error("TEST_DATABASE_URL must not be the same database as DATABASE_URL.");
  }
  return url;
}

export const db = new PrismaClient({ datasourceUrl: testDatabaseUrl() });

/** Business date used by the tests: inside fiscal year 2026-27. */
export const TODAY = "2026-12-14";

export type TestCompany = Awaited<ReturnType<typeof createTestCompany>>;

export async function createTestCompany() {
  const companyId = `test_${randomUUID()}`;
  const { fiscalYear } = await seedCompany(db, { id: companyId, name: "Test Co", businessDate: TODAY });

  const accounts = await db.account.findMany({ where: { companyId }, select: { id: true, code: true } });
  const idByCode = new Map(accounts.map((account) => [account.code, account.id]));
  const account = (code: string): string => {
    const id = idByCode.get(code);
    if (!id) throw new Error(`No account ${code}`);
    return id;
  };

  async function user(role: RoleName): Promise<Actor> {
    const created = await db.user.create({
      data: {
        name: role,
        email: `${role.toLowerCase()}-${randomUUID()}@test.local`,
        roles: { create: { companyId, role } },
      },
    });
    return { id: created.id, roles: [role] };
  }

  return {
    companyId,
    fiscalYear,
    account,
    admin: await user("ADMIN"),
    secondAdmin: await user("ADMIN"),
    accountant: await user("ACCOUNTANT"),
    assistant: await user("ACCOUNTS_ASSISTANT"),
    auditor: await user("AUDITOR"),
  };
}

export async function periodFor(companyId: string, date: string) {
  const day = new Date(`${date}T00:00:00.000Z`);
  const period = await db.fiscalPeriod.findFirst({
    where: { companyId, startDate: { lte: day }, endDate: { gte: day } },
  });
  if (!period) throw new Error(`No period for ${date}`);
  return period;
}
