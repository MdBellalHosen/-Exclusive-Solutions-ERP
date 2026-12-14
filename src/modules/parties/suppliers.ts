/**
 * Suppliers (PRD AP-1). Like customers they live in the shared parties table.
 * Each supplier can carry the VDS and TDS rate codes used when we pay them;
 * the rates themselves are kept in Settings → Tax rates with their dates.
 */
import { can } from "../../lib/permissions.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import type { Actor, Db, Tx } from "../ledger/types.ts";

export type SupplierInput = {
  companyId: string;
  name: string;
  code?: string | null;
  isForeign?: boolean;
  currency?: string | null;
  bin?: string | null;
  tin?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  contactPerson?: string | null;
  bankDetails?: string | null;
  vdsRateCode?: string | null;
  tdsRateCode?: string | null;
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
export function cleanSupplier(input: SupplierInput) {
  const name = input.name.trim();
  if (!name) throw new LedgerError("INVALID_INPUT", "Enter the supplier's name.");
  if (name.length > 200) throw new LedgerError("INVALID_INPUT", "Keep the name under 200 characters.");

  const isForeign = Boolean(input.isForeign);
  const currency = (input.currency?.trim().toUpperCase() || (isForeign ? "USD" : "BDT")).slice(0, 3);
  if (!/^[A-Z]{3}$/.test(currency)) throw new LedgerError("INVALID_INPUT", "Enter the currency as a 3-letter code, e.g. USD.");
  if (!isForeign && currency !== "BDT") {
    throw new LedgerError("INVALID_INPUT", "Local suppliers are paid in BDT. Tick 'Foreign supplier' for another currency.");
  }

  const email = optional(input.email, 120)?.toLowerCase() ?? null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new LedgerError("INVALID_INPUT", "Enter a valid email address, or leave it empty.");
  }

  return {
    name,
    code: optional(input.code, 20),
    isForeign,
    currency,
    // Foreign suppliers have no Bangladeshi BIN, and we do not deduct VDS from them.
    bin: isForeign ? null : taxNumber(input.bin, "BIN"),
    tin: taxNumber(input.tin, "TIN"),
    phone: optional(input.phone, 40),
    email,
    address: optional(input.address, 500),
    contactPerson: optional(input.contactPerson, 120),
    bankDetails: optional(input.bankDetails, 500),
    vdsRateCode: isForeign ? null : optional(input.vdsRateCode, 30)?.toUpperCase() ?? null,
    tdsRateCode: optional(input.tdsRateCode, 30)?.toUpperCase() ?? null,
    notes: optional(input.notes, 1000),
  };
}

function requireDrafting(actor: Actor): void {
  if (!can(actor.roles, "documents.draft")) {
    throw new LedgerError("NOT_ALLOWED", "Your role cannot add or change suppliers.");
  }
}

async function checkRefs(tx: Tx, companyId: string, data: ReturnType<typeof cleanSupplier>, exceptId?: string) {
  if (data.code) {
    const taken = await tx.party.findFirst({ where: { companyId, code: data.code, ...(exceptId ? { id: { not: exceptId } } : {}) } });
    if (taken) throw new LedgerError("INVALID_INPUT", `Code ${data.code} is already used by ${taken.name}.`);
  }
  for (const [code, kind] of [
    [data.vdsRateCode, "VDS"],
    [data.tdsRateCode, "TDS"],
  ] as const) {
    if (!code) continue;
    const rate = await tx.taxRate.findFirst({ where: { companyId, code, kind } });
    if (!rate) throw new LedgerError("INVALID_INPUT", `There is no ${kind} rate with code ${code}. Add it under Settings → Tax rates.`);
  }
}

export async function createSupplier(db: Db, input: SupplierInput, actor: Actor): Promise<{ id: string }> {
  requireDrafting(actor);
  const data = cleanSupplier(input);
  return db.$transaction(async (tx) => {
    await checkRefs(tx, input.companyId, data);
    const party = await tx.party.create({ data: { companyId: input.companyId, isSupplier: true, ...data } });
    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "CREATE",
      entity: "party",
      entityId: party.id,
      after: { name: data.name, supplier: true, isForeign: data.isForeign },
    });
    return { id: party.id };
  });
}

export async function updateSupplier(db: Db, partyId: string, input: SupplierInput, actor: Actor): Promise<void> {
  requireDrafting(actor);
  const data = cleanSupplier(input);
  await db.$transaction(async (tx) => {
    const existing = await tx.party.findUnique({ where: { id: partyId } });
    if (!existing || existing.companyId !== input.companyId || !existing.isSupplier) {
      throw new LedgerError("NOT_FOUND", "Supplier not found.");
    }
    if (existing.currency !== data.currency) {
      const bills = await tx.bill.count({ where: { supplierId: partyId, status: { not: "CANCELLED" } } });
      if (bills > 0) throw new LedgerError("INVALID_INPUT", "This supplier already has bills, so its currency cannot change.");
    }
    await checkRefs(tx, input.companyId, data, partyId);
    await tx.party.update({ where: { id: partyId }, data });
    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "party",
      entityId: partyId,
      before: { name: existing.name, vds: existing.vdsRateCode, tds: existing.tdsRateCode },
      after: { name: data.name, vds: data.vdsRateCode, tds: data.tdsRateCode },
    });
  });
}

export async function setSupplierActive(db: Db, partyId: string, companyId: string, active: boolean, actor: Actor) {
  requireDrafting(actor);
  await db.$transaction(async (tx) => {
    const existing = await tx.party.findUnique({ where: { id: partyId } });
    if (!existing || existing.companyId !== companyId || !existing.isSupplier) {
      throw new LedgerError("NOT_FOUND", "Supplier not found.");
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

export async function listSuppliers(db: Db, companyId: string, options: { search?: string } = {}) {
  const search = options.search?.trim();
  return db.party.findMany({
    where: {
      companyId,
      isSupplier: true,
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

export async function getSupplier(db: Db, companyId: string, partyId: string) {
  return db.party.findFirst({ where: { id: partyId, companyId, isSupplier: true } });
}
