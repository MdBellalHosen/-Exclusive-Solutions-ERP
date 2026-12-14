import type { AuditAction, Prisma } from "@prisma/client";
import type { Tx } from "./types.ts";

export type AuditInput = {
  companyId: string;
  userId: string | null;
  action: AuditAction;
  entity: string;
  entityId: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  reason?: string | null;
};

/** Records who did what (PRD: audit trail). Always called inside the same transaction as the change. */
export async function writeAudit(tx: Tx, input: AuditInput): Promise<void> {
  await tx.auditLog.create({
    data: {
      companyId: input.companyId,
      userId: input.userId,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId,
      before: input.before,
      after: input.after,
      reason: input.reason ?? null,
    },
  });
}
