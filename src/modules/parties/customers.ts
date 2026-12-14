/**
 * Customers (PRD AR-1). Customers live in the shared parties table, so one
 * company that both buys from and sells to us is a single record.
 */
import type { CustomerType } from "@prisma/client";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can } from "../../lib/permissions.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import type { Actor, Db } from "../ledger/types.ts";

export const CUSTOMER_TYPES = ["RESIDENTIAL", "COMMERCIAL", "INDUSTRIAL", "GOVERNMENT"] as const;

export type CustomerInput = {
  companyId: string;
  name: string;
  customerType: string;
  code?: string | null;
  bin?: string | null;
  tin?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  contactPerson?: string | null;
  creditLimit?: string | null;
  withholdsVat?: boolean;
  withholdsIncomeTax?: boolean;
  notes?: string | null;
};

function optional(value: string | null | undefined, max = 200): string | null {
  const text = value?.trim();
  if (!text) return null;
  if (text.length > max) throw new LedgerError("INVALID_INPUT", `Keep each field under ${max} characters.`);
  return text;
}

function taxNumber(value: string | null | undefined, label: string): string | null {
  const text = optional(value, 30);
  if (text && !/^[0-9][0-9 -]*[0-9]$/.test(text)) {
    throw new LedgerError("INVALID_INPUT", `${label} can only contain digits, spaces and hyphens.`);
  }
  return text;
}

/** Checks and tidies the form. Exported for unit tests. */
export function cleanCustomer(input: CustomerInput) {
  const name = input.name.trim();
  if (!name) throw new LedgerError("INVALID_INPUT", "Enter the customer's name.");
  if (name.length > 200) throw new LedgerError("INVALID_INPUT", "Keep the name under 200 characters.");
  if (!(CUSTOMER_TYPES as readonly string[]).includes(input.customerType)) {
    throw new LedgerError("INVALID_INPUT", "Choose the type of customer.");
  }

  const email = optional(input.email, 120)?.toLowerCase() ?? null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new LedgerError("INVALID_INPUT", "Enter a valid email address, or leave it empty.");
  }

  let creditLimit: string | null = null;
  const limitText = optional(input.creditLimit, 30);
  if (limitText) {
    let paisa: bigint;
    try {
      paisa = toPaisa(limitText);
    } catch {
      throw new LedgerError("INVALID_INPUT", "Enter the credit limit as an amount, e.g. 500000.");
    }
    if (paisa < 0n) throw new LedgerError("INVALID_INPUT", "The credit limit cannot be negative.");
    creditLimit = fromPaisa(paisa);
  }

  return {
    name,
    customerType: input.customerType as CustomerType,
    code: optional(input.code, 20),
    bin: taxNumber(input.bin, "BIN"),
    tin: taxNumber(input.tin, "TIN"),
    phone: optional(input.phone, 40),
    email,
    address: optional(input.address, 500),
    contactPerson: optional(input.contactPerson, 120),
    creditLimit,
    withholdsVat: Boolean(input.withholdsVat),
    withholdsIncomeTax: Boolean(input.withholdsIncomeTax),
    notes: optional(input.notes, 1000),
  };
}

function requireDrafting(actor: Actor): void {
  if (!can(actor.roles, "documents.draft")) {
    throw new LedgerError("NOT_ALLOWED", "Your role cannot add or change customers.");
  }
}

async function ensureCodeFree(
  db: Pick<Db, "party">,
  companyId: string,
  code: string | null,
  exceptId?: string,
) {
  if (!code) return;
  const taken = await db.party.findFirst({ where: { companyId, code, ...(exceptId ? { id: { not: exceptId } } : {}) } });
  if (taken) throw new LedgerError("INVALID_INPUT", `Code ${code} is already used by ${taken.name}.`);
}

export async function createCustomer(db: Db, input: CustomerInput, actor: Actor): Promise<{ id: string }> {
  requireDrafting(actor);
  const data = cleanCustomer(input);
  await ensureCodeFree(db, input.companyId, data.code);

  return db.$transaction(async (tx) => {
    const party = await tx.party.create({ data: { companyId: input.companyId, isCustomer: true, ...data } });
    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "CREATE",
      entity: "party",
      entityId: party.id,
      after: { name: data.name, customerType: data.customerType },
    });
    return { id: party.id };
  });
}

export async function updateCustomer(
  db: Db,
  partyId: string,
  input: CustomerInput,
  actor: Actor,
): Promise<void> {
  requireDrafting(actor);
  const data = cleanCustomer(input);

  await db.$transaction(async (tx) => {
    const existing = await tx.party.findUnique({ where: { id: partyId } });
    if (!existing || existing.companyId !== input.companyId || !existing.isCustomer) {
      throw new LedgerError("NOT_FOUND", "Customer not found.");
    }
    await ensureCodeFree(tx, input.companyId, data.code, partyId);
    await tx.party.update({ where: { id: partyId }, data });
    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "party",
      entityId: partyId,
      before: { name: existing.name },
      after: { name: data.name },
    });
  });
}

export async function setCustomerActive(
  db: Db,
  partyId: string,
  companyId: string,
  active: boolean,
  actor: Actor,
): Promise<void> {
  requireDrafting(actor);
  await db.$transaction(async (tx) => {
    const existing = await tx.party.findUnique({ where: { id: partyId } });
    if (!existing || existing.companyId !== companyId || !existing.isCustomer) {
      throw new LedgerError("NOT_FOUND", "Customer not found.");
    }
    if (existing.active === active) return;
    await tx.party.update({ where: { id: partyId }, data: { active } });
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "party",
      entityId: partyId,
      before: { active: existing.active },
      after: { active },
    });
  });
}

export async function listCustomers(db: Db, companyId: string, options: { search?: string } = {}) {
  const search = options.search?.trim();
  return db.party.findMany({
    where: {
      companyId,
      isCustomer: true,
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { code: { contains: search, mode: "insensitive" } },
              { phone: { contains: search } },
            ],
          }
        : {}),
    },
    orderBy: [{ active: "desc" }, { name: "asc" }],
    take: 200,
  });
}

export async function getCustomer(db: Db, companyId: string, partyId: string) {
  return db.party.findFirst({ where: { id: partyId, companyId, isCustomer: true } });
}
