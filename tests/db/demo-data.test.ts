import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { checkBooks } from "../../src/modules/ledger/integrity.ts";
import { LedgerError } from "../../src/modules/ledger/errors.ts";
import { reminders } from "../../src/modules/reports/reminders.ts";
import { dashboard } from "../../src/modules/reports/dashboard.ts";
import { sumAmounts } from "../../src/lib/money.ts";
import { projectsWithFigures } from "../../src/modules/projects/costing.ts";
import { projectTrend } from "../../src/modules/reports/analytics.ts";
import { seedDemo } from "../../src/modules/setup/demo-data.ts";
import { goLiveChecklist } from "../../src/modules/setup/go-live.ts";
import { createTestCompany, db, TODAY } from "./helpers.ts";

after(async () => {
  await db.$disconnect();
});

describe("demo data", () => {
  test("six months of books go in through the normal rules and balance", async () => {
    const c = await createTestCompany();
    const domain = `demo-${randomUUID().slice(0, 8)}.test`;
    const result = await seedDemo(db, { companyId: c.companyId, today: TODAY, password: "demo-password-0123", emailDomain: domain });
    assert.equal(result.goLive, "2026-07-01");
    assert.ok(result.vouchers > 100, `${result.vouchers} vouchers`);
    assert.ok(result.invoices > 15 && result.bills > 10);

    const health = await checkBooks(db, c.companyId);
    assert.deepEqual(health.problems, []);

    // Only the latest salary voucher waits for approval; supplier payments above the limit were approved.
    assert.equal(await db.voucher.count({ where: { companyId: c.companyId, status: "SUBMITTED" } }), 1);
    assert.ok((await db.vdsCertificate.count({ where: { companyId: c.companyId } })) >= 1);

    // The opening balances clearing account is back at zero once the old documents are in.
    const clearing = await db.ledgerEntry.aggregate({ where: { companyId: c.companyId, account: { code: "3900" } }, _sum: { debit: true, credit: true } });
    assert.equal(clearing._sum.debit?.toString(), clearing._sum.credit?.toString());

    // Projects of every kind for the Projects page: closed ones count as done, and the months add up to the project's own figures.
    const projects = await projectsWithFigures(db, c.companyId, { today: TODAY, sort: "progress" });
    assert.deepEqual(projects.map((p) => [p.code, p.status, p.progress]), [
      ["PRJ-2608", "RUNNING", 92],
      ["PRJ-2601", "RUNNING", 78],
      ["PRJ-2603", "RUNNING", 60],
      ["PRJ-2602", "RUNNING", 42],
      ["PRJ-2609", "RUNNING", 25],
      ["PRJ-2605", "PLANNED", 0],
      ["PRJ-2604", "COMMISSIONED", 100],
      ["PRJ-2606", "CLOSED", 100],
      ["PRJ-2607", "CLOSED", 100],
      ["PRJ-2610", "CANCELLED", 0],
    ]);
    const closed = projects.find((p) => p.code === "PRJ-2606")!;
    const months = await projectTrend(db, c.companyId, [closed.id], result.goLive, TODAY);
    assert.equal(months.length, 6);
    assert.equal(sumAmounts(months.map((m) => m.revenue)), closed.revenue);
    assert.equal(sumAmounts(months.map((m) => m.costs)), closed.cost);
    assert.equal(closed.revenue, "2200000.00");

    // Something is left for each part of the dashboard.
    const admin = await db.user.findFirstOrThrow({ where: { email: `admin@${domain}` } });
    const keys = (await reminders(db, c.companyId, TODAY, { id: admin.id, roles: ["ADMIN"] })).map((r) => r.key);
    for (const key of ["submitted", "claims", "recurring-drafts", "contract-drafts", "periods"]) assert.ok(keys.includes(key), `${key} in ${keys.join(", ")}`);
    const board = await dashboard(db, c.companyId, TODAY);
    assert.ok(board.money.accounts.length >= 4, `${board.money.accounts.length} money accounts`);
    assert.deepEqual(board.money.negative, []);
    assert.ok(board.receivables.items.length > 0 && board.payables.items.length > 0);

    const locked = await db.fiscalPeriod.count({ where: { companyId: c.companyId, status: "LOCKED" } });
    assert.equal(locked, 3);
    const checklist = await goLiveChecklist(db, c.companyId);
    const ok = new Map(checklist.items.map((item) => [item.key, item.ok]));
    assert.deepEqual([ok.get("company"), ok.get("banks"), ok.get("opening"), ok.get("clearing"), ok.get("vat")], [true, true, true, true, true]);

    // A second run is refused: demo data only goes into empty books.
    await assert.rejects(seedDemo(db, { companyId: c.companyId, today: TODAY, password: "demo-password-0123", emailDomain: domain }), LedgerError);
  });
});
