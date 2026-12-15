import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createSupplier } from "../../src/modules/parties/suppliers.ts";
import { createDraftBill, postBill } from "../../src/modules/purchases/bills.ts";
import { paySupplier } from "../../src/modules/purchases/payments.ts";
import { payablesAging, supplierAdvancesHeld, supplierStatement } from "../../src/modules/purchases/reports.ts";
import { createTestCompany, db } from "./helpers.ts";

after(async () => {
  await db.$disconnect();
});

async function setup() {
  const c = await createTestCompany();
  const supplier = async (name: string) => (await createSupplier(db, { companyId: c.companyId, name }, c.accountant)).id;
  const bill = async (supplierId: string, date: string, price: string) => {
    const { id } = await createDraftBill(
      db,
      { companyId: c.companyId, supplierId, date, lines: [{ description: "Materials", quantity: "1", unitPrice: price, accountId: c.account("5600") }] },
      c.accountant,
    );
    await postBill(db, id, c.companyId, c.accountant);
    return id;
  };
  return { ...c, supplier, bill };
}

describe("payables reports", () => {
  test("aging, advances held and a supplier statement", async () => {
    const c = await setup();
    const steel = await c.supplier("Steel Frames Ltd.");
    const cable = await c.supplier("Cable House");
    await c.bill(steel, "2026-08-10", "40000"); // PU-2627-00001
    const recent = await c.bill(steel, "2026-12-20", "10000"); // PU-2627-00002
    await c.bill(cable, "2026-11-20", "25000"); // PU-2627-00003

    // ৳4,000 paid on the December bill and ৳3,000 in advance, in one payment.
    const payment = await paySupplier(
      db,
      {
        companyId: c.companyId,
        supplierId: steel,
        date: "2026-12-28",
        paidFromAccountId: c.account("1130"),
        allocations: [{ billId: recent, amount: "4000", vds: "0", tds: "0" }],
        advance: "3000",
      },
      c.accountant,
    );
    assert.equal(payment.status, "POSTED");

    const report = await payablesAging(db, c.companyId, "2026-12-31");
    assert.deepEqual(
      report.rows.map((row) => [row.name, row.d0_30, row.d31_60, row.d90_plus, row.total]),
      [
        ["Steel Frames Ltd.", "6000.00", "0.00", "40000.00", "46000.00"],
        ["Cable House", "0.00", "25000.00", "0.00", "25000.00"],
      ],
    );
    assert.equal(report.totals.total, "71000.00");

    const before = await payablesAging(db, c.companyId, "2026-12-25");
    assert.deepEqual(before.rows.map((row) => [row.name, row.total]), [
      ["Steel Frames Ltd.", "50000.00"],
      ["Cable House", "25000.00"],
    ]);

    assert.deepEqual(await supplierAdvancesHeld(db, c.companyId, "2026-12-31"), [
      { supplierId: steel, name: "Steel Frames Ltd.", advances: "3000.00", lcMargin: "0.00" },
    ]);
    assert.deepEqual(await supplierAdvancesHeld(db, c.companyId, "2026-12-27"), []);

    const statement = await supplierStatement(db, c.companyId, steel, "2026-12-01", "2026-12-31");
    assert.equal(statement.opening, "-40000.00");
    assert.deepEqual(
      statement.lines.map((line) => [line.number, line.debit, line.credit, line.balance]),
      [
        ["PU-2627-00002", "0.00", "10000.00", "-50000.00"],
        ["PV-2627-00001", "4000.00", "0.00", "-46000.00"],
        ["PV-2627-00001", "3000.00", "0.00", "-43000.00"],
      ],
    );
    assert.equal(statement.closing, "-43000.00");
  });
});
