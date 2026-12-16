import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { auditLink, auditTrail } from "../../src/modules/ledger/audit-trail.ts";
import { checkBooks } from "../../src/modules/ledger/integrity.ts";
import { createDraftVoucher, postVoucher, reverseVoucher } from "../../src/modules/ledger/vouchers.ts";
import { createTestCompany, db } from "./helpers.ts";

after(async () => {
  await db.$disconnect();
});

async function setup() {
  const c = await createTestCompany();
  const pay = async (date: string, amount: string) => {
    const { id } = await createDraftVoucher(
      db,
      { companyId: c.companyId, type: "PAYMENT", date, narration: "Rent", lines: [{ accountId: c.account("6200"), debit: amount }, { accountId: c.account("1130"), credit: amount }] },
      c.accountant,
    );
    await postVoucher(db, id, c.companyId, c.accountant);
    return id;
  };
  const first = await pay("2026-11-05", "12000");
  await pay("2026-12-05", "15000");
  await reverseVoucher(db, first, c.companyId, c.accountant, { date: "2026-12-10", reason: "Paid twice" });
  return { ...c, first };
}

describe("books health", () => {
  test("posted books are in order, reversals included", async () => {
    const c = await setup();
    const result = await checkBooks(db, c.companyId);
    assert.deepEqual([result.healthy, result.vouchers, result.debit, result.credit], [true, 3, "39000.00", "39000.00"]);
  });

  test("a monthly summary that drifts from the ledger is reported", async () => {
    const c = await setup();
    const december = await db.fiscalPeriod.findFirstOrThrow({ where: { companyId: c.companyId, label: "Dec 2026" } });
    await db.monthlyBalance.update({
      where: { accountId_fiscalPeriodId: { accountId: c.account("6200"), fiscalPeriodId: december.id } },
      data: { debit: { increment: 1 } },
    });
    const result = await checkBooks(db, c.companyId);
    assert.equal(result.healthy, false);
    assert.deepEqual(result.problems, [{ kind: "MONTHLY", message: "The Dec 2026 summary for account 6200 does not match its entries." }]);
  });
});

describe("audit trail", () => {
  test("filters by record, action and person, and links to the record", async () => {
    const c = await setup();
    const all = await auditTrail(db, c.companyId, {});
    assert.ok(all.total >= 6);
    assert.ok(all.entities.includes("voucher"));
    const posts = await auditTrail(db, c.companyId, { entity: "voucher", action: "POST" });
    assert.equal(posts.total, 3);
    const history = await auditTrail(db, c.companyId, { entityId: c.first });
    assert.deepEqual(history.rows.map((r) => r.action).sort(), ["CREATE", "POST", "REVERSE"]);
    assert.equal(history.rows.find((r) => r.action === "REVERSE")?.reason, "Paid twice");
    const byAdmin = await auditTrail(db, c.companyId, { userId: c.admin.id });
    assert.equal(byAdmin.total, 0);
    assert.equal(auditLink("voucher", c.first), `/vouchers/${c.first}`);
    assert.equal(auditLink("fiscal_period", "x"), null);
  });
});
