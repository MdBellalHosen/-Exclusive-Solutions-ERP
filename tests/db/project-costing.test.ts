import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { setAccountCostHead } from "../../src/modules/ledger/accounts.ts";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { createDraftVoucher, postVoucher } from "../../src/modules/ledger/vouchers.ts";
import { decideClaim, submitClaim } from "../../src/modules/expenses/claims.ts";
import { createCustomer } from "../../src/modules/parties/customers.ts";
import { createSupplier } from "../../src/modules/parties/suppliers.ts";
import { projectPnl, runningProjects, setProjectBudget } from "../../src/modules/projects/costing.ts";
import { createProject, updateProject, type ProjectInput } from "../../src/modules/projects/projects.ts";
import { createDraftBill, postBill } from "../../src/modules/purchases/bills.ts";
import { paySupplier } from "../../src/modules/purchases/payments.ts";
import { cancelInvoice, createDraftInvoice, postInvoice } from "../../src/modules/sales/invoices.ts";
import { recordReceipt } from "../../src/modules/sales/receipts.ts";
import { createTestCompany, db } from "./helpers.ts";

after(async () => {
  await db.$disconnect();
});

async function rejectsWith(promise: Promise<unknown>, code: LedgerErrorCode, message?: RegExp) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof LedgerError, `expected a LedgerError, got ${String(error)}`);
    assert.equal(error.code, code, error.message);
    if (message) assert.match(error.message, message);
    return true;
  });
}

/**
 * A ৳10,00,000 rooftop with a budget of ৳8,20,000, billed ৳4,00,000 + VAT (5% retention),
 * with ৳3,58,000 of cost: panels and structure on a bill, and transport paid from the bank.
 */
async function setup() {
  const c = await createTestCompany();
  await db.company.update({ where: { id: c.companyId }, data: { bin: "004567891-0101" } });
  const { id: customerId } = await createCustomer(db, { companyId: c.companyId, name: "Meghna Dyeing", customerType: "INDUSTRIAL" }, c.accountant);
  const { id: supplierId } = await createSupplier(db, { companyId: c.companyId, name: "SunPower Traders", bin: "001234567-0101" }, c.accountant);
  const base: ProjectInput = {
    companyId: c.companyId,
    code: "PRJ-9",
    name: "300 kW rooftop, Narayanganj",
    customerId,
    type: "ROOFTOP",
    status: "RUNNING",
    contractValue: "1000000",
    retentionPercent: "5",
  };
  const { id: projectId } = await createProject(db, base, c.accountant);
  await setProjectBudget(
    db,
    { companyId: c.companyId, projectId, budgets: { EQUIPMENT: "6,00,000", STRUCTURE: "80000", LABOUR: "120000", TRANSPORT: "20000", OTHER: "" } },
    c.accountant,
  );

  const vat = await db.taxRate.findFirstOrThrow({ where: { companyId: c.companyId, code: "VAT-STD" } });
  const { id: invoiceId } = await createDraftInvoice(
    db,
    {
      companyId: c.companyId,
      customerId,
      projectId,
      date: "2026-11-10",
      dueDate: "2026-12-10",
      retentionPercent: "5",
      lines: [{ description: "Supply and installation, first part", quantity: "1", unitPrice: "400000", vatRateId: vat.id, incomeAccountId: c.account("4100") }],
    },
    c.accountant,
  );
  await postInvoice(db, invoiceId, c.companyId, c.accountant); // 4,60,000: 4,37,000 receivable + 23,000 retention

  const { id: billId } = await createDraftBill(
    db,
    {
      companyId: c.companyId,
      supplierId,
      supplierInvoiceNo: "SP-2207",
      date: "2026-11-15",
      projectId,
      lines: [
        { description: "580 W panels", quantity: "1", unitPrice: "300000", accountId: c.account("5100") },
        { description: "GI mounting structure", quantity: "1", unitPrice: "50000", accountId: c.account("5150") },
      ],
    },
    c.accountant,
  );
  await postBill(db, billId, c.companyId, c.accountant);

  const { id: claimId } = await submitClaim(
    db,
    { companyId: c.companyId, date: "2026-11-20", amount: "8000", expenseAccountId: c.account("5500"), projectId, description: "Truck to site", paidFrom: c.account("1130") },
    c.assistant,
  );
  await decideClaim(db, claimId, c.companyId, { approve: true }, c.accountant);

  await recordReceipt(
    db,
    {
      companyId: c.companyId,
      customerId,
      date: "2026-12-01",
      depositAccountId: c.account("1130"),
      amountReceived: "200000",
      allocations: [{ invoiceId, amount: "200000" }],
    },
    c.accountant,
  );
  await paySupplier(
    db,
    { companyId: c.companyId, supplierId, date: "2026-12-02", paidFromAccountId: c.account("1130"), allocations: [{ billId, amount: "40000" }] },
    c.accountant,
  );
  return { ...c, customerId, supplierId, projectId, invoiceId, billId, base };
}

describe("project profit and budget", () => {
  test("revenue, cost by budget head, margin and cash in against cash out", async () => {
    const c = await setup();
    const pnl = await projectPnl(db, c.companyId, c.projectId, { today: "2026-12-16" });
    assert.deepEqual(
      [pnl.revenue, pnl.cost, pnl.margin, pnl.marginPercent, pnl.budgetedMarginPercent],
      ["400000.00", "358000.00", "42000.00", "10.5", "18.0"],
    );
    assert.deepEqual(
      pnl.budget.lines.map((l) => [l.head, l.budget, l.actual, l.usedPercent]),
      [
        ["EQUIPMENT", "600000.00", "300000.00", "50.0"],
        ["STRUCTURE", "80000.00", "50000.00", "62.5"],
        ["LABOUR", "120000.00", "0.00", "0.0"],
        ["TRANSPORT", "20000.00", "8000.00", "40.0"],
      ],
    );
    assert.deepEqual([pnl.budget.budget, pnl.budget.actual], ["820000.00", "358000.00"]);
    // Received ৳2,00,000; paid ৳40,000 to the supplier and ৳8,000 for transport.
    assert.deepEqual([pnl.received, pnl.paid, pnl.netCash], ["200000.00", "48000.00", "152000.00"]);
    assert.deepEqual([pnl.owed, pnl.overdue], ["237000.00", "237000.00"]);
    const early = await projectPnl(db, c.companyId, c.projectId, { today: "2026-12-05" });
    assert.equal(early.overdue, "0.00");

    // A period shows only what was posted in it.
    const november = await projectPnl(db, c.companyId, c.projectId, { today: "2026-12-16", from: "2026-11-01", to: "2026-11-30" });
    assert.deepEqual([november.revenue, november.cost, november.received, november.paid], ["400000.00", "358000.00", "0.00", "8000.00"]);
  });

  test("an account moved to another budget head moves its costs with it", async () => {
    const c = await setup();
    await setAccountCostHead(db, c.account("5150"), c.companyId, "CABLING", c.admin);
    const pnl = await projectPnl(db, c.companyId, c.projectId, { today: "2026-12-16" });
    const cabling = pnl.budget.lines.find((l) => l.head === "CABLING");
    assert.deepEqual([cabling?.budget, cabling?.actual, cabling?.over], ["0.00", "50000.00", true]);
    await rejectsWith(setAccountCostHead(db, c.account("5150"), c.companyId, "LABOUR", c.accountant), "NOT_ALLOWED");
    await rejectsWith(setAccountCostHead(db, c.account("1130"), c.companyId, "LABOUR", c.admin), "INVALID_INPUT", /cost accounts/);
  });

  test("budgets reject bad amounts, and clearing a head removes it", async () => {
    const c = await setup();
    await rejectsWith(setProjectBudget(db, { companyId: c.companyId, projectId: c.projectId, budgets: { LABOUR: "-5" } }, c.accountant), "INVALID_INPUT", /negative/);
    await rejectsWith(setProjectBudget(db, { companyId: c.companyId, projectId: c.projectId, budgets: { CRANE: "5" } }, c.accountant), "INVALID_INPUT");
    await rejectsWith(setProjectBudget(db, { companyId: c.companyId, projectId: c.projectId, budgets: { LABOUR: "5" } }, c.auditor), "NOT_ALLOWED");
    await setProjectBudget(db, { companyId: c.companyId, projectId: c.projectId, budgets: { LABOUR: "" } }, c.accountant);
    const heads = await db.projectBudget.findMany({ where: { projectId: c.projectId }, orderBy: { costHead: "asc" } });
    assert.deepEqual(heads.map((b) => b.costHead).sort(), ["EQUIPMENT", "STRUCTURE", "TRANSPORT"]);
  });

  test("running projects sort by lowest margin or most overdue", async () => {
    const c = await setup();
    const { id: other } = await createProject(
      db,
      { companyId: c.companyId, code: "PRJ-10", name: "50 kW off-grid, Sylhet", type: "OFF_GRID", status: "RUNNING", contractValue: "300000" },
      c.accountant,
    );
    const { id: claimId } = await submitClaim(
      db,
      { companyId: c.companyId, date: "2026-12-03", amount: "2500", expenseAccountId: c.account("5600"), projectId: other, description: "Site survey", paidFrom: c.account("1110") },
      c.assistant,
    );
    await decideClaim(db, claimId, c.companyId, { approve: true }, c.accountant);

    const byMargin = await runningProjects(db, c.companyId, { today: "2026-12-16" });
    assert.deepEqual(byMargin.map((p) => [p.code, p.marginPercent, p.overdue]), [
      ["PRJ-10", null, "0.00"],
      ["PRJ-9", "10.5", "237000.00"],
    ]);
    const byOverdue = await runningProjects(db, c.companyId, { today: "2026-12-16", sort: "overdue" });
    assert.deepEqual(byOverdue.map((p) => p.code), ["PRJ-9", "PRJ-10"]);
    assert.equal(byOverdue[0].budgetUsedPercent, "43.7");
  });
});

describe("closing a project", () => {
  test("waits for draft work, then refuses new income and costs but lets money settle", async () => {
    const c = await setup();
    const vat = await db.taxRate.findFirstOrThrow({ where: { companyId: c.companyId, code: "VAT-STD" } });
    const { id: draft } = await createDraftInvoice(
      db,
      {
        companyId: c.companyId,
        customerId: c.customerId,
        projectId: c.projectId,
        date: "2026-12-10",
        lines: [{ description: "Extra works", quantity: "1", unitPrice: "10000", vatRateId: vat.id, incomeAccountId: c.account("4100") }],
      },
      c.accountant,
    );
    await rejectsWith(updateProject(db, c.projectId, { ...c.base, status: "CLOSED" }, c.accountant), "INVALID_INPUT", /1 draft invoice/);
    await cancelInvoice(db, draft, c.companyId, c.accountant);
    await updateProject(db, c.projectId, { ...c.base, status: "CLOSED" }, c.accountant);

    // A late cost cannot land on the closed project.
    const { id: late } = await createDraftVoucher(
      db,
      {
        companyId: c.companyId,
        type: "PAYMENT",
        date: "2026-12-12",
        narration: "Late site cleaning",
        lines: [
          { accountId: c.account("5600"), debit: "3000", projectId: c.projectId },
          { accountId: c.account("1110"), credit: "3000" },
        ],
      },
      c.accountant,
    );
    await rejectsWith(postVoucher(db, late, c.companyId, c.accountant), "INVALID_INPUT", /PRJ-9 is closed/);

    // The customer still pays, retention included, and the supplier is still paid.
    await recordReceipt(
      db,
      {
        companyId: c.companyId,
        customerId: c.customerId,
        date: "2026-12-14",
        depositAccountId: c.account("1130"),
        amountReceived: "260000",
        allocations: [{ invoiceId: c.invoiceId, amount: "237000", retention: "23000" }],
      },
      c.accountant,
    );
    await paySupplier(
      db,
      { companyId: c.companyId, supplierId: c.supplierId, date: "2026-12-15", paidFromAccountId: c.account("1130"), allocations: [{ billId: c.billId, amount: "30000" }] },
      c.accountant,
    );
    const pnl = await projectPnl(db, c.companyId, c.projectId, { today: "2026-12-16" });
    assert.deepEqual([pnl.revenue, pnl.cost, pnl.received, pnl.paid, pnl.owed], ["400000.00", "358000.00", "460000.00", "78000.00", "0.00"]);

    // Reopening allows the late cost again.
    await updateProject(db, c.projectId, { ...c.base, status: "COMMISSIONED" }, c.accountant);
    await postVoucher(db, late, c.companyId, c.accountant);
  });
});
