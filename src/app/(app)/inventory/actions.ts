"use server";

import { revalidatePath } from "next/cache";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { deleteMovement, deleteStockItem, recordMovement, saveStockItem } from "@/modules/inventory/stock";
import { isLedgerError } from "@/modules/ledger/errors";

export type StockActionState = { error?: string; saved?: boolean } | undefined;

async function run(work: () => Promise<unknown>): Promise<StockActionState> {
  try {
    await work();
  } catch (error) {
    if (isLedgerError(error)) return { error: error.message };
    throw error;
  }
  revalidatePath("/inventory");
  return { saved: true };
}

const reader = (formData: FormData) => (name: string) => String(formData.get(name) ?? "");

export async function saveItemAction(_prev: StockActionState, formData: FormData): Promise<StockActionState> {
  const user = await requireUser();
  const text = reader(formData);
  const input = {
    companyId: DEFAULT_COMPANY_ID,
    sku: text("sku"),
    name: text("name"),
    category: text("category"),
    unit: text("unit"),
    unitCost: text("unitCost"),
    reorderLevel: text("reorderLevel"),
  };
  return run(() => saveStockItem(prisma, text("id") || null, input, user));
}

export async function moveStockAction(_prev: StockActionState, formData: FormData): Promise<StockActionState> {
  const user = await requireUser();
  const text = reader(formData);
  const input = {
    companyId: DEFAULT_COMPANY_ID,
    itemId: text("itemId"),
    type: text("type"),
    date: text("date"),
    quantity: text("quantity"),
    unitCost: text("unitCost"),
    projectId: text("projectId"),
    note: text("note"),
  };
  return run(() => recordMovement(prisma, input, user));
}

export async function deleteStockAction(_prev: StockActionState, formData: FormData): Promise<StockActionState> {
  const user = await requireUser();
  const text = reader(formData);
  return run(() =>
    text("kind") === "item" ? deleteStockItem(prisma, DEFAULT_COMPANY_ID, text("id"), user) : deleteMovement(prisma, DEFAULT_COMPANY_ID, text("id"), user),
  );
}
