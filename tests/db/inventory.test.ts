import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { deleteMovement, deleteStockItem, recordMovement, saveStockItem, stockList } from "../../src/modules/inventory/stock.ts";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { clearAllEntries } from "../../src/modules/admin/purge.ts";
import { createProject, setProgress } from "../../src/modules/projects/projects.ts";
import { recentActivity, trend } from "../../src/modules/reports/analytics.ts";
import { profitAndLoss } from "../../src/modules/reports/statements.ts";
import { createDraftVoucher, postVoucher } from "../../src/modules/ledger/vouchers.ts";
import { createTestCompany, db, TODAY, type TestCompany } from "./helpers.ts";

after(async () => {
  await db.$disconnect();
});

async function rejectsWith(promise: Promise<unknown>, code: LedgerErrorCode) {
  await assert.rejects(promise, (error: unknown) => error instanceof LedgerError && error.code === code);
}

const panel = (c: TestCompany) => ({ companyId: c.companyId, sku: "pv-585", name: "585 W panel", category: "PANEL", unit: "pcs", unitCost: "17400", reorderLevel: "10" });
const move = (c: TestCompany, itemId: string, type: string, quantity: string, extra = {}) =>
  recordMovement(db, { companyId: c.companyId, itemId, type, date: TODAY, quantity, ...extra }, c.assistant);
const onHand = async (c: TestCompany) => (await stockList(db, c.companyId))[0];

describe("inventory", () => {
  test("stock goes in, out and is corrected by a count; it never falls below zero", async () => {
    const c = await createTestCompany();
    const { id } = await saveStockItem(db, null, panel(c), c.assistant);
    await move(c, id, "IN", "50", { unitCost: "18000" });
    await move(c, id, "OUT", "12.5");
    let row = await onHand(c);
    assert.deepEqual([row.sku, row.onHand, row.value, row.level], ["PV-585", "37.5", "675000.00", "ok"]);

    await rejectsWith(move(c, id, "OUT", "38"), "INVALID_INPUT");
    await move(c, id, "COUNT", "8");
    row = await onHand(c);
    assert.deepEqual([row.onHand, row.level], ["8", "low"]);
    await rejectsWith(move(c, id, "COUNT", "8"), "INVALID_INPUT");
  });

  test("two people cannot issue the same last units", async () => {
    const c = await createTestCompany();
    const { id } = await saveStockItem(db, null, panel(c), c.assistant);
    await move(c, id, "IN", "10");
    const results = await Promise.allSettled([move(c, id, "OUT", "7"), move(c, id, "OUT", "7")]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal((await onHand(c)).onHand, "3");
  });

  test("only an Admin deletes, and not a receipt that was used", async () => {
    const c = await createTestCompany();
    const { id } = await saveStockItem(db, null, panel(c), c.assistant);
    await rejectsWith(saveStockItem(db, null, panel(c), c.assistant), "INVALID_INPUT");
    await rejectsWith(saveStockItem(db, id, panel(c), c.auditor), "NOT_ALLOWED");
    const received = await move(c, id, "IN", "10");
    const issued = await move(c, id, "OUT", "4");
    await rejectsWith(deleteMovement(db, c.companyId, issued.id, c.accountant), "NOT_ALLOWED");
    await rejectsWith(deleteMovement(db, c.companyId, received.id, c.admin), "INVALID_INPUT");
    await deleteMovement(db, c.companyId, issued.id, c.admin);
    await deleteMovement(db, c.companyId, received.id, c.admin);
    await deleteStockItem(db, c.companyId, id, c.admin);
    assert.equal((await stockList(db, c.companyId)).length, 0);
  });

  test("another company's item cannot be touched, and clearing entries empties the stock", async () => {
    const c = await createTestCompany();
    const other = await createTestCompany();
    const { id } = await saveStockItem(db, null, panel(c), c.assistant);
    await move(c, id, "IN", "10");
    await rejectsWith(move(other, id, "OUT", "1"), "NOT_FOUND");
    await rejectsWith(deleteStockItem(db, other.companyId, id, other.admin), "NOT_FOUND");
    await clearAllEntries(db, c.companyId, c.admin, { parties: false, projects: false }, "CLEAR");
    assert.equal((await onHand(c)).onHand, "0");
  });
});

describe("project progress", () => {
  test("the accounts team and the project's own manager set it, within 0 to 100", async () => {
    const c = await createTestCompany();
    const manager = async () => {
      const u = await db.user.create({ data: { name: "PM", email: `pm-${crypto.randomUUID()}@test.local`, roles: { create: { companyId: c.companyId, role: "PROJECT_MANAGER" } } } });
      return { id: u.id, roles: ["PROJECT_MANAGER"] as const };
    };
    const [mine, stranger] = [await manager(), await manager()];
    const { id } = await createProject(db, { companyId: c.companyId, code: "P-1", name: "Roof", type: "ROOFTOP", status: "RUNNING", managerId: mine.id }, c.assistant);
    await setProgress(db, id, c.companyId, "40", mine);
    assert.equal((await db.project.findUniqueOrThrow({ where: { id } })).progressPercent, 40);
    await rejectsWith(setProgress(db, id, c.companyId, "50", stranger), "NOT_ALLOWED");
    await rejectsWith(setProgress(db, id, c.companyId, "50", c.auditor), "NOT_ALLOWED");
    await rejectsWith(setProgress(db, id, c.companyId, "101", c.assistant), "INVALID_INPUT");
  });
});

describe("trend", () => {
  test("adds up to the profit and loss, and ends at today's balance", async () => {
    const c = await createTestCompany();
    const post = async (type: "PAYMENT" | "RECEIPT", date: string, debit: string, credit: string, amount: string) => {
      const { id } = await createDraftVoucher(
        db,
        { companyId: c.companyId, type, date, lines: [{ accountId: c.account(debit), debit: amount }, { accountId: c.account(credit), credit: amount }] },
        c.accountant,
      );
      await postVoucher(db, id, c.companyId, c.accountant);
    };
    await post("RECEIPT", "2026-11-05", "1110", "4500", "90000");
    await post("PAYMENT", "2026-12-03", "6200", "1110", "20000");
    await post("RECEIPT", "2026-12-10", "1110", "4500", "15000");

    const months = await trend(db, c.companyId, "2026-11-01", TODAY, "month");
    assert.deepEqual(months.map((m) => [m.revenue, m.costs, m.profit, m.balance]), [
      ["90000.00", "0.00", "90000.00", "90000.00"],
      ["15000.00", "20000.00", "-5000.00", "85000.00"],
    ]);
    const days = await trend(db, c.companyId, "2026-12-01", TODAY, "day");
    assert.equal(days.at(-1)?.balance, "85000.00", "the opening balance is carried in");
    const pnl = await profitAndLoss(db, c.companyId, { from: "2026-12-01", to: TODAY });
    assert.equal(pnl.netProfit.amount, months[1].profit);
    assert.equal((await recentActivity(db, c.companyId, 2)).length, 2);
  });
});
