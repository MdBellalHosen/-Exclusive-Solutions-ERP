/**
 * The company's own details. They are printed on every Mushak 6.3 tax invoice,
 * which must show the seller's name, address and BIN.
 */
import { can } from "../../lib/permissions.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import type { Actor, Db } from "../ledger/types.ts";

export type CompanyDetailsInput = {
  name: string;
  bin?: string | null;
  tin?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
};

function optional(value: string | null | undefined, max: number): string | null {
  const text = value?.trim();
  if (!text) return null;
  if (text.length > max) throw new LedgerError("INVALID_INPUT", `Keep each field under ${max} characters.`);
  return text;
}

export async function updateCompanyDetails(
  db: Db,
  companyId: string,
  input: CompanyDetailsInput,
  actor: Actor,
): Promise<void> {
  if (!can(actor.roles, "settings.manage")) {
    throw new LedgerError("NOT_ALLOWED", "Only an Admin can change the company details.");
  }
  const name = input.name.trim();
  if (!name) throw new LedgerError("INVALID_INPUT", "Enter the company name.");
  for (const [label, value] of [
    ["BIN", input.bin],
    ["TIN", input.tin],
  ] as const) {
    const text = value?.trim();
    if (text && !/^[0-9][0-9 -]*[0-9]$/.test(text)) {
      throw new LedgerError("INVALID_INPUT", `${label} can only contain digits, spaces and hyphens.`);
    }
  }

  const data = {
    name,
    bin: optional(input.bin, 30),
    tin: optional(input.tin, 30),
    address: optional(input.address, 500),
    phone: optional(input.phone, 60),
    email: optional(input.email, 120),
  };

  await db.$transaction(async (tx) => {
    const before = await tx.company.findUnique({ where: { id: companyId } });
    if (!before) throw new LedgerError("NOT_FOUND", "Company not found.");
    await tx.company.update({ where: { id: companyId }, data });
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "company",
      entityId: companyId,
      before: { name: before.name, bin: before.bin, tin: before.tin, address: before.address },
      after: { name: data.name, bin: data.bin, tin: data.tin, address: data.address },
    });
  });
}
