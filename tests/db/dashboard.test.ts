import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createDraftVoucher, postVoucher } from "../../src/modules/ledger/vouchers.ts";
import { createCustomer } from "../../src/modules/parties/customers.ts";
import { createSupplier } from "../../src/modules/parties/suppliers.ts";
import { createProject } from "../../src/modules/projects/projects.ts";
import { createDraftBill, postBill } from "../../src/modules/purchases/bills.ts";
import { dashboard, payablesDue, receivablesDue } from "../../src/modules/reports/dashboard.ts";
import { createDraftInvoice, postInvoice } from "../../src/modules/sales/invoices.ts";
import { recordReceipt } from "../../src/modules/sales/receipts.ts";
import { createTestCompany, db } from "./helpers.ts";

after(async () => {
  await db.$disconnect();
});

const TODAY = "2026-12-16";

async function setup() {
  const c = await createTestCompany();
  await db.company.update({ where: { id: c.companyId }, data: { bin: "004567891-0101" } });
  const { id: customerId } = await createCustomer(db, { companyId: c.companyId, name: "Karim Steel", customerType: "INDUSTRIAL" }, c.accountant);
  const { id: projectId } = await createProject(
    db,
    { companyId: c.companyId, code: "PRJ-1", name: "60 kW rooftop", type: "ROOFTOP", status: "RUNNING", contractValue: "500000", customerId },
    c.accountant,
  );
  const invoice = async (date: string, dueDate: string | null, price: string, withProject = false) => {
    const { id } = await createDraftInvoice(
      db,
      {
        companyId: c.companyId,
        customerId,
        projectId: withProject ? projectId : null,
        date,
        dueDate,
        lines: [{ description: "Solar works", quantity: "1", unitPrice: price, incomeAccountId: c.account("4100") }],
      },
      c.accountant,
    );
    await postInvoice(db, id, c.companyId, c.accountant);
    return id;
  };
  await invoice("2026-11-01", "2026-12-01", "20000"); // overdue
  await invoice("2026-12-10", "2026-12-19", "30000", true); // due in 3 days
  await invoice("2026-12-10", "2027-01-05", "40000"); // later
  const paid = await invoice("2026-12-02", "2026-12-18", "5000"); // paid
  await recordReceipt(
    db,
    { companyId: c.companyId, customerId, date: "2026-12-03", depositAccountId: c.account("1130"), amountReceived: "5000", allocations: [{ invoiceId: paid, amount: "5000" }] },
    c.accountant,
  );

  const { id: supplierId } = await createSupplier(db, { companyId: c.companyId, name: "Volt Traders" }, c.accountant);
  const bill = async (date: string, dueDate: string | null, price: string) => {
    const { id } = await createDraftBill(
      db,
      { companyId: c.companyId, supplierId, projectId, date, dueDate, lines: [{ description: "Panels", quantity: "1", unitPrice: price, accountId: c.account("5100") }] },
      c.accountant,
    );
    await postBill(db, id, c.companyId, c.accountant);
  };
  await bill("2026-12-14", "2026-12-18", "12000"); // due in 2 days
  await bill("2026-10-20", null, "3000"); // no due date: due on the bill date, so overdue

  const { id: rent } = await createDraftVoucher(
    db,
    {
      companyId: c.companyId,
      type: "PAYMENT",
      date: "2026-12-05",
      narration: "Rent",
      lines: [
        { accountId: c.account("6200"), debit: "8000" },
        { accountId: c.account("1110"), credit: "8000" },
      ],
    },
    c.accountant,
  );
  await postVoucher(db, rent, c.companyId, c.accountant);
  return { ...c, projectId };
}

describe("dashboard", () => {
  test("receivables and payables due this week, with what is already overdue", async () => {
    const c = await setup();
    const r = await receivablesDue(db, c.companyId, TODAY);
    assert.deepEqual([r.overdue, r.dueSoon], ["20000.00", "30000.00"]);
    assert.deepEqual(r.items.map((i) => [i.amount, i.overdue]), [
      ["20000.00", true],
      ["30000.00", false],
    ]);
    const p = await payablesDue(db, c.companyId, TODAY);
    assert.deepEqual([p.overdue, p.dueSoon], ["3000.00", "12000.00"]);
  });

  test("balances today, this month's result and the lowest-margin projects", async () => {
    const c = await setup();
    const d = await dashboard(db, c.companyId, TODAY);
    const balance = (code: string) => d.money.accounts.find((m) => m.code === code)?.balance;
    assert.deepEqual([balance("1110"), balance("1130"), d.money.total], ["-8000.00", "5000.00", "-3000.00"]);
    assert.deepEqual(d.money.negative, ["Cash in hand"]);
    // December: ৳75,000 invoiced; ৳12,000 bill and ৳8,000 rent.
    assert.deepEqual([d.month.income, d.month.expenses, d.month.net], ["75000.00", "20000.00", "55000.00"]);
    assert.deepEqual(d.lowestMargin.map((p) => [p.code, p.revenue, p.cost, p.marginPercent]), [["PRJ-1", "30000.00", "15000.00", "50.0"]]);
  });
});
