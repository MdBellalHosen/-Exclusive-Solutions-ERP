/**
 * Users and roles (PRD: roles and permissions). Admins manage people from the
 * Users & roles screen; `npm run create-user` uses provisionUser() to make the first Admin.
 */
import { randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { can, isRole, type RoleName } from "../../lib/permissions.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import type { Actor, Db, Tx } from "../ledger/types.ts";

export const MIN_PASSWORD_LENGTH = 10;

/** 16 random URL-safe characters. */
export function generateTemporaryPassword(): string {
  return randomBytes(12).toString("base64url");
}

function cleanEmail(email: string): string {
  const value = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    throw new LedgerError("INVALID_INPUT", "Enter a valid email address.");
  }
  return value;
}

function cleanName(name: string): string {
  const value = name.trim();
  if (!value) throw new LedgerError("INVALID_INPUT", "Enter the person's name.");
  return value;
}

function requireUserAdmin(actor: Actor): void {
  if (!can(actor.roles, "users.manage")) {
    throw new LedgerError("NOT_ALLOWED", "Only an Admin can manage users.");
  }
}

async function setPassword(tx: Tx, userId: string, password: string): Promise<void> {
  const hash = await hashPassword(password);
  const login = await tx.authAccount.findFirst({ where: { userId, providerId: "credential" } });
  if (login) {
    await tx.authAccount.update({ where: { id: login.id }, data: { password: hash } });
  } else {
    await tx.authAccount.create({
      data: { userId, accountId: userId, providerId: "credential", password: hash },
    });
  }
}

async function findCompanyUser(tx: Tx, userId: string, companyId: string) {
  const user = await tx.user.findFirst({
    where: { id: userId, roles: { some: { companyId } } },
    include: { roles: { where: { companyId } } },
  });
  if (!user) throw new LedgerError("NOT_FOUND", "User not found.");
  return user;
}

async function activeAdminCount(tx: Tx, companyId: string, excludingUserId: string): Promise<number> {
  return tx.user.count({
    where: { id: { not: excludingUserId }, active: true, roles: { some: { companyId, role: "ADMIN" } } },
  });
}

export type ProvisionInput = {
  companyId: string;
  email: string;
  name: string;
  role: RoleName;
  /** Leave out to generate a temporary password. */
  password?: string;
};

/**
 * Creates the user, or resets their password, and adds the role. No permission
 * check: it is for the setup script and for createUser() below.
 */
export async function provisionUser(db: Db, input: ProvisionInput) {
  const email = cleanEmail(input.email);
  const name = cleanName(input.name);
  if (!isRole(input.role)) throw new LedgerError("INVALID_INPUT", "Choose a role.");
  if (input.password !== undefined && input.password.length < MIN_PASSWORD_LENGTH) {
    throw new LedgerError("INVALID_INPUT", `The password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  const password = input.password ?? generateTemporaryPassword();

  return db.$transaction(async (tx) => {
    const company = await tx.company.findUnique({ where: { id: input.companyId } });
    if (!company) throw new LedgerError("NOT_FOUND", "The company does not exist yet. Run the seed first.");

    const existing = await tx.user.findUnique({ where: { email } });
    const user = existing
      ? await tx.user.update({ where: { id: existing.id }, data: { name, active: true } })
      : await tx.user.create({ data: { email, name, emailVerified: true } });

    await setPassword(tx, user.id, password);
    await tx.userRole.upsert({
      where: { userId_companyId_role: { userId: user.id, companyId: company.id, role: input.role } },
      update: {},
      create: { userId: user.id, companyId: company.id, role: input.role },
    });

    return { user, company, created: !existing, password, generated: input.password === undefined };
  });
}

/** An Admin adds a new person. Returns a temporary password to hand over once. */
export async function createUser(
  db: Db,
  input: { companyId: string; email: string; name: string; role: string },
  actor: Actor,
): Promise<{ userId: string; temporaryPassword: string }> {
  requireUserAdmin(actor);
  if (!isRole(input.role)) throw new LedgerError("INVALID_INPUT", "Choose a role.");
  const email = cleanEmail(input.email);
  if (await db.user.findUnique({ where: { email } })) {
    throw new LedgerError("INVALID_INPUT", "A user with this email already exists.");
  }

  const result = await provisionUser(db, { ...input, email, role: input.role });
  await db.$transaction((tx) =>
    writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "CREATE",
      entity: "user",
      entityId: result.user.id,
      after: { email, role: input.role },
    }),
  );
  return { userId: result.user.id, temporaryPassword: result.password };
}

/** Replaces a person's roles. Admins cannot remove their own Admin role or the last Admin. */
export async function setUserRoles(
  db: Db,
  userId: string,
  companyId: string,
  roles: readonly string[],
  actor: Actor,
): Promise<void> {
  requireUserAdmin(actor);
  const wanted = [...new Set(roles)];
  if (wanted.length === 0) {
    throw new LedgerError("INVALID_INPUT", "Give at least one role. To remove someone's access, deactivate them.");
  }
  if (!wanted.every(isRole)) throw new LedgerError("INVALID_INPUT", "Unknown role.");
  const next = wanted as RoleName[];

  await db.$transaction(async (tx) => {
    const user = await findCompanyUser(tx, userId, companyId);
    const before = user.roles.map((r) => r.role).sort();
    const losesAdmin = before.includes("ADMIN") && !next.includes("ADMIN");

    if (losesAdmin && userId === actor.id) {
      throw new LedgerError("INVALID_INPUT", "You cannot remove your own Admin role.");
    }
    if (losesAdmin && user.active && (await activeAdminCount(tx, companyId, userId)) === 0) {
      throw new LedgerError("INVALID_INPUT", "The company needs at least one active Admin.");
    }

    await tx.userRole.deleteMany({ where: { userId, companyId } });
    await tx.userRole.createMany({ data: next.map((role) => ({ userId, companyId, role })) });
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "user",
      entityId: userId,
      before: { roles: before },
      after: { roles: [...next].sort() },
    });
  });
}

/** Deactivating signs the person out everywhere and blocks new sign-ins. */
export async function setUserActive(
  db: Db,
  userId: string,
  companyId: string,
  active: boolean,
  actor: Actor,
): Promise<void> {
  requireUserAdmin(actor);
  if (!active && userId === actor.id) {
    throw new LedgerError("INVALID_INPUT", "You cannot deactivate yourself.");
  }

  await db.$transaction(async (tx) => {
    const user = await findCompanyUser(tx, userId, companyId);
    if (user.active === active) return;
    const isAdmin = user.roles.some((r) => r.role === "ADMIN");
    if (!active && isAdmin && (await activeAdminCount(tx, companyId, userId)) === 0) {
      throw new LedgerError("INVALID_INPUT", "The company needs at least one active Admin.");
    }

    await tx.user.update({ where: { id: userId }, data: { active } });
    if (!active) await tx.session.deleteMany({ where: { userId } });
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "user",
      entityId: userId,
      before: { active: user.active },
      after: { active },
    });
  });
}

/** Sets a new temporary password, signs the person out everywhere and returns the password once. */
export async function resetPassword(
  db: Db,
  userId: string,
  companyId: string,
  actor: Actor,
): Promise<{ temporaryPassword: string }> {
  requireUserAdmin(actor);
  const temporaryPassword = generateTemporaryPassword();

  await db.$transaction(async (tx) => {
    await findCompanyUser(tx, userId, companyId);
    await setPassword(tx, userId, temporaryPassword);
    await tx.session.deleteMany({ where: { userId } });
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "user",
      entityId: userId,
      after: { password: "reset" },
    });
  });
  return { temporaryPassword };
}

export async function listUsers(db: Db, companyId: string) {
  return db.user.findMany({
    where: { roles: { some: { companyId } } },
    orderBy: [{ active: "desc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      email: true,
      active: true,
      twoFactorEnabled: true,
      createdAt: true,
      roles: { where: { companyId }, select: { role: true } },
    },
  });
}
