/**
 * Inventory: items, and the movements that add to or take from them. What is on hand is always
 * the sum of the movements, so it can never drift from its history.
 *
 * This counts units only. The ledger is not touched: equipment is expensed to its project when
 * the supplier's bill is posted (PRD), so posting stock here as well would count the cost twice.
 */
import type { StockCategory } from "@prisma/client";
import { fromDbDate, toDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can } from "../../lib/permissions.ts";
import { fromQuantity, parseStored, STOCK_CATEGORIES, stockLevel, stockValue, toQuantity } from "../../lib/stock.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import type { Actor, Db, Tx } from "../ledger/types.ts";

export type StockItemInput = { companyId: string; sku: string; name: string; category: string; unit: string; unitCost: string; reorderLevel: string };

function requireStock(actor: Actor): void {
  if (!can(actor.roles, "documents.draft")) throw new LedgerError("NOT_ALLOWED", "Your role cannot change stock.");
}

function requireAdmin(actor: Actor): void {
  if (!actor.roles.includes("ADMIN")) throw new LedgerError("NOT_ALLOWED", "Only an Admin can delete this.");
}

function quantity(value: string, label: string): bigint {
  try {
    return toQuantity(value);
  } catch {
    throw new LedgerError("INVALID_INPUT", `Enter the ${label} as a number, e.g. 12 or 12.5.`);
  }
}

function price(value: string): string {
  const text = value.trim();
  let paisa = 0n;
  try {
    if (text) paisa = toPaisa(text);
  } catch {
    throw new LedgerError("INVALID_INPUT", "Enter the price as an amount in Taka.");
  }
  if (paisa < 0n) throw new LedgerError("INVALID_INPUT", "The price cannot be negative.");
  if (paisa > 10n ** 13n) throw new LedgerError("INVALID_INPUT", "That price is too large.");
  return fromPaisa(paisa);
}

function cleanItem(input: StockItemInput) {
  const sku = input.sku.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9./-]{0,29}$/.test(sku)) throw new LedgerError("INVALID_INPUT", "Enter an item code of up to 30 letters, digits, dots, - or /.");
  const name = input.name.trim();
  if (!name || name.length > 160) throw new LedgerError("INVALID_INPUT", "Enter the item's name, up to 160 characters.");
  if (!(STOCK_CATEGORIES as readonly string[]).includes(input.category)) throw new LedgerError("INVALID_INPUT", "Choose the category.");
  const unit = input.unit.trim() || "pcs";
  if (unit.length > 12) throw new LedgerError("INVALID_INPUT", "Keep the unit short, e.g. pcs or m.");
  return {
    sku,
    name,
    category: input.category as StockCategory,
    unit,
    unitCost: price(input.unitCost),
    reorderLevel: fromQuantity(quantity(input.reorderLevel || "0", "reorder level")),
  };
}

export async function saveStockItem(db: Db, itemId: string | null, input: StockItemInput, actor: Actor): Promise<{ id: string }> {
  requireStock(actor);
  const data = cleanItem(input);
  return db.$transaction(async (tx) => {
    const taken = await tx.stockItem.findFirst({ where: { companyId: input.companyId, sku: data.sku } });
    if (taken && taken.id !== itemId) throw new LedgerError("INVALID_INPUT", `Code ${data.sku} is already used by ${taken.name}.`);
    const before = itemId ? await tx.stockItem.findFirst({ where: { id: itemId, companyId: input.companyId } }) : null;
    if (itemId && !before) throw new LedgerError("NOT_FOUND", "Item not found. It may have been deleted.");
    const item = itemId
      ? await tx.stockItem.update({ where: { id: itemId }, data })
      : await tx.stockItem.create({ data: { companyId: input.companyId, ...data } });
    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: itemId ? "UPDATE" : "CREATE",
      entity: "stock_item",
      entityId: item.id,
      before: before ? { sku: before.sku, name: before.name, unitCost: before.unitCost.toString() } : undefined,
      after: { sku: data.sku, name: data.name, unitCost: data.unitCost },
    });
    return { id: item.id };
  });
}

/** Locks the item, so two people issuing the last units at once cannot both succeed. */
async function lockItem(tx: Tx, companyId: string, itemId: string) {
  await tx.$queryRaw`SELECT id FROM stock_items WHERE id = ${itemId} FOR UPDATE`;
  const item = await tx.stockItem.findFirst({ where: { id: itemId, companyId } });
  if (!item) throw new LedgerError("NOT_FOUND", "Item not found. It may have been deleted.");
  const sum = await tx.stockMovement.aggregate({ where: { itemId }, _sum: { quantity: true } });
  return { item, onHand: parseStored(sum._sum.quantity) };
}

export type MovementInput = {
  companyId: string;
  itemId: string;
  type: string;
  date: string;
  /** Units moved; for a count, the units actually on the shelf. */
  quantity: string;
  /** Stock in only: the price paid per unit, which becomes the item's price. */
  unitCost?: string;
  projectId?: string | null;
  note?: string;
};

export async function recordMovement(db: Db, input: MovementInput, actor: Actor): Promise<{ id: string }> {
  requireStock(actor);
  if (input.type !== "IN" && input.type !== "OUT" && input.type !== "COUNT") throw new LedgerError("INVALID_INPUT", "Choose stock in, stock out or stock count.");
  const type = input.type;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || Number.isNaN(Date.parse(input.date))) throw new LedgerError("INVALID_INPUT", "Enter the date.");
  const entered = quantity(input.quantity, "quantity");
  if (type !== "COUNT" && entered === 0n) throw new LedgerError("INVALID_INPUT", "Enter a quantity above zero.");
  const note = input.note?.trim() || null;
  if (note && note.length > 300) throw new LedgerError("INVALID_INPUT", "Keep the note under 300 characters.");

  return db.$transaction(async (tx) => {
    const { item, onHand } = await lockItem(tx, input.companyId, input.itemId);
    if (type === "OUT" && entered > onHand) {
      throw new LedgerError("INVALID_INPUT", `Only ${fromQuantity(onHand)} ${item.unit} of ${item.name} left.`);
    }
    const signed = type === "IN" ? entered : type === "OUT" ? -entered : entered - onHand;
    if (signed === 0n) throw new LedgerError("INVALID_INPUT", "The count matches the stock already, so there is nothing to correct.");
    const projectId = type === "OUT" ? input.projectId?.trim() || null : null;
    if (projectId && !(await tx.project.findFirst({ where: { id: projectId, companyId: input.companyId } }))) {
      throw new LedgerError("INVALID_INPUT", "Choose the project.");
    }
    const movement = await tx.stockMovement.create({
      data: { companyId: input.companyId, itemId: item.id, type, date: toDbDate(input.date), quantity: fromQuantity(signed), projectId, note, createdById: actor.id },
    });
    if (type === "IN" && input.unitCost?.trim()) await tx.stockItem.update({ where: { id: item.id }, data: { unitCost: price(input.unitCost) } });
    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "CREATE",
      entity: "stock_movement",
      entityId: movement.id,
      after: { item: item.name, type, quantity: fromQuantity(signed) },
    });
    return { id: movement.id };
  });
}

/** Admin only: removes one movement, unless what is left would fall below zero. */
export async function deleteMovement(db: Db, companyId: string, movementId: string, actor: Actor): Promise<void> {
  requireAdmin(actor);
  await db.$transaction(async (tx) => {
    const found = await tx.stockMovement.findFirst({ where: { id: movementId, companyId } });
    if (!found) throw new LedgerError("NOT_FOUND", "This movement was deleted already.");
    const { item, onHand } = await lockItem(tx, companyId, found.itemId);
    if (onHand - parseStored(found.quantity) < 0n) {
      throw new LedgerError("INVALID_INPUT", `Some of this stock was used already, so deleting it would leave ${item.name} below zero. Delete the stock out first.`);
    }
    await tx.stockMovement.delete({ where: { id: movementId } });
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "DELETE",
      entity: "stock_movement",
      entityId: movementId,
      before: { item: item.name, type: found.type, quantity: found.quantity.toString() },
    });
  });
}

/** Admin only: removes an item with all its movements. */
export async function deleteStockItem(db: Db, companyId: string, itemId: string, actor: Actor): Promise<void> {
  requireAdmin(actor);
  await db.$transaction(async (tx) => {
    const { item, onHand } = await lockItem(tx, companyId, itemId);
    await tx.stockItem.delete({ where: { id: itemId } });
    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "DELETE",
      entity: "stock_item",
      entityId: itemId,
      before: { sku: item.sku, name: item.name, onHand: fromQuantity(onHand) },
    });
  });
}

/** Every item with what is on hand and its value at the latest price, by name. */
export async function stockList(db: Db, companyId: string) {
  const [items, sums] = await Promise.all([
    db.stockItem.findMany({ where: { companyId }, orderBy: { name: "asc" } }),
    db.stockMovement.groupBy({ by: ["itemId"], where: { companyId }, _sum: { quantity: true } }),
  ]);
  const byItem = new Map(sums.map((s) => [s.itemId, parseStored(s._sum.quantity)]));
  return items.map((item) => {
    const onHand = byItem.get(item.id) ?? 0n;
    return {
      id: item.id,
      sku: item.sku,
      name: item.name,
      category: item.category,
      unit: item.unit,
      unitCost: item.unitCost.toString(),
      reorderLevel: fromQuantity(parseStored(item.reorderLevel)),
      onHand: fromQuantity(onHand),
      value: fromPaisa(stockValue(onHand, toPaisa(item.unitCost.toString()))),
      level: stockLevel(onHand, parseStored(item.reorderLevel)),
    };
  });
}

export type StockRow = Awaited<ReturnType<typeof stockList>>[number];

/** The latest movements, newest first. */
export async function recentMovements(db: Db, companyId: string, take = 15) {
  const rows = await db.stockMovement.findMany({
    where: { companyId },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take,
    include: { item: { select: { name: true, unit: true } }, project: { select: { id: true, code: true, name: true } }, createdBy: { select: { name: true } } },
  });
  return rows.map((m) => ({
    id: m.id,
    type: m.type,
    date: fromDbDate(m.date),
    item: m.item.name,
    unit: m.item.unit,
    quantity: fromQuantity(parseStored(m.quantity)),
    project: m.project,
    note: m.note,
    by: m.createdBy.name,
  }));
}
