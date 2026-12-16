/**
 * Receipt photos and documents (PRD EXP-1). Until object storage is set up they are kept in the
 * database, so they are limited to small images and PDFs.
 */
import { randomUUID } from "node:crypto";
import { can } from "../../lib/permissions.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import type { Actor, Db, Tx } from "../ledger/types.ts";

export const MAX_ATTACHMENT_BYTES = 3 * 1024 * 1024;
export const ATTACHMENT_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"] as const;

export type UploadedFile = { name: string; type: string; bytes: Uint8Array };

export function checkUpload(file: UploadedFile): void {
  if (file.bytes.byteLength === 0) throw new LedgerError("INVALID_INPUT", "The file is empty.");
  if (file.bytes.byteLength > MAX_ATTACHMENT_BYTES) {
    throw new LedgerError("INVALID_INPUT", "The file is larger than 3 MB. Take the photo at a lower size.");
  }
  if (!(ATTACHMENT_TYPES as readonly string[]).includes(file.type)) {
    throw new LedgerError("INVALID_INPUT", "Attach a photo (JPG, PNG, WebP, HEIC) or a PDF.");
  }
}

export async function saveAttachmentInTx(
  tx: Tx,
  input: { companyId: string; ownerType: string; ownerId: string; file: UploadedFile },
  actor: Actor,
): Promise<{ id: string }> {
  checkUpload(input.file);
  const name = input.file.name.replace(/[^\w .()-]/g, "_").slice(0, 120) || "receipt";
  const attachment = await tx.attachment.create({
    data: {
      companyId: input.companyId,
      ownerType: input.ownerType,
      ownerId: input.ownerId,
      fileName: name,
      mimeType: input.file.type,
      sizeBytes: input.file.bytes.byteLength,
      storageKey: `db/${randomUUID()}`,
      uploadedById: actor.id,
      data: new Uint8Array(input.file.bytes),
    },
  });
  return { id: attachment.id };
}

export async function listAttachments(db: Db, companyId: string, ownerType: string, ownerId: string) {
  return db.attachment.findMany({
    where: { companyId, ownerType, ownerId },
    orderBy: { createdAt: "asc" },
    select: { id: true, fileName: true, mimeType: true, sizeBytes: true, createdAt: true },
  });
}

/** A receipt, bill copy or PDF kept with a voucher (PRD VCH-6). Allowed at any status: it changes no figures. */
export async function attachToVoucher(
  db: Db,
  input: { companyId: string; voucherId: string; file: UploadedFile },
  actor: Actor,
): Promise<{ id: string }> {
  if (!can(actor.roles, "attachments.upload")) throw new LedgerError("NOT_ALLOWED", "Your role cannot attach files.");
  checkUpload(input.file);
  return db.$transaction(async (tx) => {
    const voucher = await tx.voucher.findFirst({ where: { id: input.voucherId, companyId: input.companyId }, select: { id: true } });
    if (!voucher) throw new LedgerError("NOT_FOUND", "Voucher not found.");
    const saved = await saveAttachmentInTx(tx, { companyId: input.companyId, ownerType: "voucher", ownerId: voucher.id, file: input.file }, actor);
    await writeAudit(tx, { companyId: input.companyId, userId: actor.id, action: "UPDATE", entity: "voucher", entityId: voucher.id, after: { attached: input.file.name } });
    return saved;
  });
}
