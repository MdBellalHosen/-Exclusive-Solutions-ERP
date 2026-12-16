/**
 * Cheque register (PRD BNK-2): cheques we issue and cheques we receive, with their status.
 * Post-dated cheques show in a due list. A received cheque that bounces can reverse the
 * receipt it was entered with, in the same step.
 */
import type { ChequeDirection } from "@prisma/client";
import { fromDbDate, toDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can } from "../../lib/permissions.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import type { Actor, Db, Tx } from "../ledger/types.ts";
import { reverseVoucherInTx } from "../ledger/vouchers.ts";

export type ChequeInput = {
  companyId: string;
  direction: string;
  chequeNo: string;
  bankName: string;
  chequeDate: string;
  amount: string;
  partyId?: string | null;
  /** Our bank account the cheque is drawn on (issued) or deposited to (received). */
  bankAccountId?: string | null;
  voucherId?: string | null;
  notes?: string | null;
};

/** Cheque details entered on a receipt or payment form. */
export type ChequeDetails = { number?: string | null; bankName?: string | null; date?: string | null };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function requirePermission(actor: Actor, permission: "documents.draft" | "documents.post", message: string) {
  if (!can(actor.roles, permission)) throw new LedgerError("NOT_ALLOWED", message);
}

function addDays(isoDate: string, days: number): string {
  const day = new Date(`${isoDate}T00:00:00.000Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

/** Records a cheque inside a transaction the caller holds; used by receipts and payments too. */
export async function recordChequeInTx(tx: Tx, input: ChequeInput, actor: Actor): Promise<{ id: string }> {
  if (input.direction !== "ISSUED" && input.direction !== "RECEIVED") {
    throw new LedgerError("INVALID_INPUT", "Choose whether we issued or received the cheque.");
  }
  const chequeNo = input.chequeNo.trim();
  if (!/^[A-Za-z0-9 /-]{1,30}$/.test(chequeNo)) throw new LedgerError("INVALID_INPUT", "Enter the cheque number.");
  const bankName = input.bankName.trim();
  if (!bankName || bankName.length > 80) throw new LedgerError("INVALID_INPUT", "Enter the bank the cheque is drawn on.");
  if (!ISO_DATE.test(input.chequeDate)) throw new LedgerError("INVALID_INPUT", "Enter the date written on the cheque.");
  let amount: bigint;
  try {
    amount = toPaisa(input.amount.trim());
  } catch {
    throw new LedgerError("INVALID_INPUT", "Enter the cheque amount.");
  }
  if (amount <= 0n) throw new LedgerError("INVALID_INPUT", "The cheque amount must be more than zero.");

  const partyId = input.partyId?.trim() || null;
  if (partyId && !(await tx.party.findFirst({ where: { id: partyId, companyId: input.companyId } }))) {
    throw new LedgerError("INVALID_INPUT", "The party was not found.");
  }
  const bankAccountId = input.bankAccountId?.trim() || null;
  if (bankAccountId) {
    const account = await tx.account.findFirst({ where: { id: bankAccountId, companyId: input.companyId } });
    if (!account?.isBank) throw new LedgerError("INVALID_INPUT", "Choose one of our bank accounts.");
  }
  const voucherId = input.voucherId?.trim() || null;
  if (voucherId && !(await tx.voucher.findFirst({ where: { id: voucherId, companyId: input.companyId } }))) {
    throw new LedgerError("INVALID_INPUT", "The voucher was not found.");
  }

  const duplicate = await tx.cheque.findFirst({
    where: {
      companyId: input.companyId,
      direction: input.direction as ChequeDirection,
      chequeNo,
      bankName: { equals: bankName, mode: "insensitive" },
      status: { not: "CANCELLED" },
    },
  });
  if (duplicate) throw new LedgerError("INVALID_INPUT", `Cheque ${chequeNo} of ${bankName} is already in the register.`);

  const cheque = await tx.cheque.create({
    data: {
      companyId: input.companyId,
      direction: input.direction as ChequeDirection,
      chequeNo,
      bankName,
      chequeDate: toDbDate(input.chequeDate),
      amount: fromPaisa(amount),
      partyId,
      bankAccountId,
      voucherId,
      notes: input.notes?.trim() || null,
    },
  });
  await writeAudit(tx, {
    companyId: input.companyId,
    userId: actor.id,
    action: "CREATE",
    entity: "cheque",
    entityId: cheque.id,
    after: { direction: input.direction, chequeNo, bankName, amount: fromPaisa(amount) },
  });
  return { id: cheque.id };
}

export async function recordCheque(db: Db, input: ChequeInput, actor: Actor): Promise<{ id: string }> {
  requirePermission(actor, "documents.draft", "Your role cannot record cheques.");
  return db.$transaction((tx) => recordChequeInTx(tx, input, actor));
}

/** True when a receipt or payment form carries cheque details. */
export function hasCheque(details: ChequeDetails | null | undefined): details is ChequeDetails {
  return Boolean(details?.number?.trim());
}

async function pendingCheque(tx: Tx, chequeId: string, companyId: string) {
  const cheque = await tx.cheque.findUnique({ where: { id: chequeId } });
  if (!cheque || cheque.companyId !== companyId) throw new LedgerError("NOT_FOUND", "Cheque not found.");
  if (cheque.status !== "PENDING") throw new LedgerError("INVALID_STATUS", "Only a pending cheque can change.");
  return cheque;
}

/** The bank has paid the cheque (issued) or credited it to us (received). */
export async function clearCheque(db: Db, chequeId: string, companyId: string, clearedOn: string, actor: Actor) {
  requirePermission(actor, "documents.post", "Your role cannot clear cheques.");
  if (!ISO_DATE.test(clearedOn)) throw new LedgerError("INVALID_INPUT", "Enter the date the cheque cleared.");
  await db.$transaction(async (tx) => {
    const cheque = await pendingCheque(tx, chequeId, companyId);
    if (clearedOn < fromDbDate(cheque.chequeDate)) {
      throw new LedgerError("INVALID_INPUT", "A cheque cannot clear before the date written on it.");
    }
    await tx.cheque.update({ where: { id: chequeId }, data: { status: "CLEARED", clearedOn: toDbDate(clearedOn) } });
    await writeAudit(tx, { companyId, userId: actor.id, action: "UPDATE", entity: "cheque", entityId: chequeId, after: { status: "CLEARED", clearedOn } });
  });
}

/**
 * The cheque bounced. For a received cheque entered with a posted receipt, the receipt can be
 * reversed in the same step, so the customer owes the money again.
 */
export async function bounceCheque(
  db: Db,
  chequeId: string,
  companyId: string,
  input: { date: string; reason: string; reverseVoucher: boolean },
  actor: Actor,
): Promise<{ reversal: string | null }> {
  requirePermission(actor, "documents.post", "Your role cannot mark cheques bounced.");
  const reason = input.reason.trim();
  if (!reason) throw new LedgerError("INVALID_INPUT", "Say why the cheque bounced, e.g. insufficient funds.");
  if (!ISO_DATE.test(input.date)) throw new LedgerError("INVALID_INPUT", "Enter the date the cheque bounced.");
  return db.$transaction(async (tx) => {
    const cheque = await pendingCheque(tx, chequeId, companyId);
    let reversal: string | null = null;
    if (input.reverseVoucher && cheque.voucherId) {
      const voucher = await tx.voucher.findUnique({ where: { id: cheque.voucherId }, include: { reversedBy: { select: { id: true } } } });
      if (voucher?.status === "POSTED" && !voucher.reversedBy) {
        ({ number: reversal } = await reverseVoucherInTx(tx, voucher.id, companyId, actor, {
          date: input.date,
          reason: `Cheque ${cheque.chequeNo} bounced: ${reason}`,
        }));
      }
    }
    await tx.cheque.update({
      where: { id: chequeId },
      data: { status: "BOUNCED", notes: [cheque.notes, `Bounced ${input.date}: ${reason}`].filter(Boolean).join("\n") },
    });
    await writeAudit(tx, { companyId, userId: actor.id, action: "UPDATE", entity: "cheque", entityId: chequeId, reason, after: { status: "BOUNCED", reversal } });
    return { reversal };
  });
}

/** A cheque we wrote that will not be presented, e.g. a spoiled leaf or a replaced cheque. */
export async function cancelCheque(db: Db, chequeId: string, companyId: string, reason: string, actor: Actor) {
  requirePermission(actor, "documents.post", "Your role cannot cancel cheques.");
  if (!reason.trim()) throw new LedgerError("INVALID_INPUT", "Say why the cheque is cancelled.");
  await db.$transaction(async (tx) => {
    const cheque = await pendingCheque(tx, chequeId, companyId);
    await tx.cheque.update({
      where: { id: chequeId },
      data: { status: "CANCELLED", notes: [cheque.notes, `Cancelled: ${reason.trim()}`].filter(Boolean).join("\n") },
    });
    await writeAudit(tx, { companyId, userId: actor.id, action: "CANCEL", entity: "cheque", entityId: chequeId, reason });
  });
}

export async function listCheques(
  db: Db,
  companyId: string,
  filter: { direction?: "ISSUED" | "RECEIVED"; status?: "PENDING" | "CLEARED" | "BOUNCED" | "CANCELLED" } = {},
) {
  return db.cheque.findMany({
    where: { companyId, ...(filter.direction ? { direction: filter.direction } : {}), ...(filter.status ? { status: filter.status } : {}) },
    orderBy: [{ chequeDate: filter.status === "PENDING" ? "asc" : "desc" }, { createdAt: "desc" }],
    take: 300,
    include: {
      party: { select: { id: true, name: true } },
      bankAccount: { select: { code: true, name: true } },
      voucher: { select: { id: true, number: true, status: true } },
    },
  });
}

/** Pending cheques dated up to `days` ahead (post-dated cheques coming due), and overdue ones. */
export async function chequesDue(db: Db, companyId: string, today: string, days = 7) {
  const cheques = await db.cheque.findMany({
    where: { companyId, status: "PENDING", chequeDate: { lte: toDbDate(addDays(today, days)) } },
    orderBy: [{ chequeDate: "asc" }],
    include: { party: { select: { id: true, name: true } }, voucher: { select: { id: true, number: true, status: true } } },
  });
  return cheques.map((cheque) => {
    const date = fromDbDate(cheque.chequeDate);
    return { ...cheque, date, state: date < today ? ("OVERDUE" as const) : date === today ? ("TODAY" as const) : ("SOON" as const) };
  });
}
