/** Reading the audit trail (PRD "Audit trail"): who did what, when, with before and after values. */
import type { AuditAction, Prisma } from "@prisma/client";
import { toDbDate } from "../../lib/dates.ts";
import type { Db } from "./types.ts";

export const AUDIT_PAGE_SIZE = 100;

export type AuditFilters = { entity?: string | null; userId?: string | null; action?: AuditAction | null; from?: string | null; to?: string | null; entityId?: string | null };

export async function auditTrail(db: Db, companyId: string, filters: AuditFilters, page = 1) {
  const where: Prisma.AuditLogWhereInput = {
    companyId,
    ...(filters.entity ? { entity: filters.entity } : {}),
    ...(filters.entityId ? { entityId: filters.entityId } : {}),
    ...(filters.userId ? { userId: filters.userId } : {}),
    ...(filters.action ? { action: filters.action } : {}),
    ...(filters.from || filters.to
      ? {
          createdAt: {
            ...(filters.from ? { gte: toDbDate(filters.from) } : {}),
            // The whole of the last day, in Dhaka time (UTC+6).
            ...(filters.to ? { lt: new Date(toDbDate(filters.to).getTime() + 18 * 3600_000) } : {}),
          },
        }
      : {}),
  };
  const [rows, total, entities] = await Promise.all([
    db.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (Math.max(page, 1) - 1) * AUDIT_PAGE_SIZE,
      take: AUDIT_PAGE_SIZE,
      include: { user: { select: { name: true } } },
    }),
    db.auditLog.count({ where }),
    db.auditLog.groupBy({ by: ["entity"], where: { companyId }, orderBy: { entity: "asc" } }),
  ]);
  return { rows, total, pages: Math.max(1, Math.ceil(total / AUDIT_PAGE_SIZE)), entities: entities.map((e) => e.entity) };
}

/** Where a logged record can be opened, when it has a page. */
export function auditLink(entity: string, id: string): string | null {
  const pages: Record<string, string> = {
    voucher: "/vouchers",
    invoice: "/invoices",
    bill: "/bills",
    credit_note: "/credit-notes",
    debit_note: "/debit-notes",
    party: "/customers",
    project: "/projects",
    expense_claim: "/expenses",
    cheque: "/cheques",
  };
  if (entity === "stock_item") return "/inventory";
  return pages[entity] ? `${pages[entity]}/${id}` : null;
}
