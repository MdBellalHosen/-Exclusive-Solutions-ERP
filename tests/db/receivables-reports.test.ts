import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createCustomer } from "../../src/modules/parties/customers.ts";
import { createDraftInvoice, postInvoice } from "../../src/modules/sales/invoices.ts";
import { recordReceipt } from "../../src/modules/sales/receipts.ts";
import { customerStatement, receivablesAging } from "../../src/modules/sales/reports.ts";
import { createTestCompany, db } from "./helpers.ts";

after(async () => {
  await db.$disconnect();
});

async function setup() {
  const c = await createTestCompany();
  await db.company.update({ where: { id: c.companyId }, data: { bin: "004567891-0101" } });
  const customer = async (name: string) =>
    (await createCustomer(db, { companyId: c.companyId, name, customerType: "COMMERCIAL" }, c.accountant)).id;
  const invoice = async (customerId: string, date: string, price: string, retentionPercent?: string) => {
    const { id } = await createDraftInvoice(
      db,
      {
        companyId: c.companyId,
        customerId,
        date,
        retentionPercent,
        lines: [{ description: "Works", quantity: "1", unitPrice: price, incomeAccountId: c.account("4100") }],
      },
      c.accountant,
    );
    await postInvoice(db, id, c.companyId, c.accountant);
    return id;
  };
  return { ...c, customer, invoice };
}

describe("receivables reports", () => {
  test("aging puts each customer's open amounts in buckets by invoice age, without retention", async () => {
    const c = await setup();
    const clinic = await c.customer("City Clinic");
    const school = await c.customer("Green School");

    await c.invoice(clinic, "2026-08-15", "40000"); // 138 days before 31/12
    const recent = await c.invoice(clinic, "2026-12-20", "10000", "10"); // 1,000 retention
    await c.invoice(school, "2026-11-20", "25000"); // 41 days

    await recordReceipt(
      db,
      {
        companyId: c.companyId,
        customerId: clinic,
        date: "2026-12-28",
        depositAccountId: c.account("1130"),
        amountReceived: "4000",
        allocations: [{ invoiceId: recent, amount: "4000" }],
      },
      c.accountant,
    );

    const report = await receivablesAging(db, c.companyId, "2026-12-31");
    assert.deepEqual(
      report.rows.map((row) => [row.name, row.d0_30, row.d31_60, row.d90_plus, row.total, row.oldest]),
      [
        ["City Clinic", "5000.00", "0.00", "40000.00", "45000.00", "2026-08-15"],
        ["Green School", "0.00", "25000.00", "0.00", "25000.00", "2026-11-20"],
      ],
    );
    assert.equal(report.totals.total, "70000.00");

    // As at an earlier day: the receipt of 28/12 and the invoice of 20/12 had not happened yet.
    const before = await receivablesAging(db, c.companyId, "2026-12-25");
    assert.deepEqual(
      before.rows.map((row) => [row.name, row.d0_30, row.total]),
      [
        ["City Clinic", "9000.00", "49000.00"],
        ["Green School", "0.00", "25000.00"],
      ],
    );
    const november = await receivablesAging(db, c.companyId, "2026-11-30");
    assert.deepEqual(
      november.rows.map((row) => [row.name, row.d0_30, row.d90_plus, row.total]),
      [
        ["City Clinic", "0.00", "40000.00", "40000.00"],
        ["Green School", "25000.00", "0.00", "25000.00"],
      ],
    );
  });

  test("a statement shows the opening balance, each posting and the running balance", async () => {
    const c = await setup();
    const clinic = await c.customer("City Clinic");
    await c.invoice(clinic, "2026-08-15", "40000");
    const december = await c.invoice(clinic, "2026-12-20", "10000");
    await recordReceipt(
      db,
      {
        companyId: c.companyId,
        customerId: clinic,
        date: "2026-12-28",
        depositAccountId: c.account("1130"),
        amountReceived: "12000",
        allocations: [{ invoiceId: december, amount: "10000" }],
      },
      c.accountant,
    );

    const statement = await customerStatement(db, c.companyId, clinic, "2026-12-01", "2026-12-31");
    assert.equal(statement.opening, "40000.00");
    assert.deepEqual(
      statement.lines.map((line) => [line.number, line.debit, line.credit, line.balance]),
      [
        ["SV-2627-00002", "10000.00", "0.00", "50000.00"],
        ["RV-2627-00001", "0.00", "10000.00", "40000.00"],
        ["RV-2627-00001", "0.00", "2000.00", "38000.00"],
      ],
    );
    assert.equal(statement.closing, "38000.00");
  });
});
