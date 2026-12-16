import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createDraftVoucher, postVoucher } from "../../src/modules/ledger/vouchers.ts";
import { createCustomer } from "../../src/modules/parties/customers.ts";
import { createSupplier } from "../../src/modules/parties/suppliers.ts";
import { createProject } from "../../src/modules/projects/projects.ts";
import { createDraftBill, postBill } from "../../src/modules/purchases/bills.ts";
import { paySupplier } from "../../src/modules/purchases/payments.ts";
import { reportRows } from "../../src/modules/reports/export.ts";
import {
  balanceSheet,
  cashFlow,
  dayBook,
  expensesByCategory,
  generalLedger,
  profitAndLoss,
  trialBalanceReport,
} from "../../src/modules/reports/statements.ts";
import { createDraftInvoice, postInvoice } from "../../src/modules/sales/invoices.ts";
import { recordReceipt } from "../../src/modules/sales/receipts.ts";
import { createTestCompany, db } from "./helpers.ts";

after(async () => {
  await db.$disconnect();
});

const DECEMBER = { from: "2026-12-01", to: "2026-12-31" };

/**
 * November: ৳5,00,000 share capital into the bank; ৳12,000 rent from the bank.
 * December: a ৳1,00,000 + VAT sale on a project, collected in full; a ৳60,000 + VAT equipment bill on
 * the same project, ৳40,000 paid; ৳15,000 rent in cash; a ৳30,000 vehicle; ৳10,000 moved bank to cash.
 */
async function setup() {
  const c = await createTestCompany();
  await db.company.update({ where: { id: c.companyId }, data: { bin: "004567891-0101" } });
  const manual = async (type: "RECEIPT" | "PAYMENT" | "CONTRA", date: string, narration: string, lines: { accountId: string; debit?: string; credit?: string }[]) => {
    const { id } = await createDraftVoucher(db, { companyId: c.companyId, type, date, narration, lines }, c.accountant);
    await postVoucher(db, id, c.companyId, c.accountant);
    return id;
  };
  await manual("RECEIPT", "2026-11-01", "Share capital paid in", [
    { accountId: c.account("1130"), debit: "500000" },
    { accountId: c.account("3100"), credit: "500000" },
  ]);
  await manual("PAYMENT", "2026-11-05", "November office rent", [
    { accountId: c.account("6200"), debit: "12000" },
    { accountId: c.account("1130"), credit: "12000" },
  ]);

  const { id: projectId } = await createProject(
    db,
    { companyId: c.companyId, code: "PRJ-3", name: "100 kW rooftop", type: "ROOFTOP", status: "RUNNING", contractValue: "100000" },
    c.accountant,
  );
  const vat = await db.taxRate.findFirstOrThrow({ where: { companyId: c.companyId, code: "VAT-STD" } });
  const { id: customerId } = await createCustomer(db, { companyId: c.companyId, name: "Shapla Foods", customerType: "INDUSTRIAL" }, c.accountant);
  const { id: invoiceId } = await createDraftInvoice(
    db,
    {
      companyId: c.companyId,
      customerId,
      projectId,
      date: "2026-12-02",
      lines: [{ description: "Rooftop solar", quantity: "1", unitPrice: "100000", vatRateId: vat.id, incomeAccountId: c.account("4100") }],
    },
    c.accountant,
  );
  await postInvoice(db, invoiceId, c.companyId, c.accountant);
  await manual("PAYMENT", "2026-12-03", "December office rent", [
    { accountId: c.account("6200"), debit: "15000" },
    { accountId: c.account("1110"), credit: "15000" },
  ]);
  await recordReceipt(
    db,
    { companyId: c.companyId, customerId, date: "2026-12-05", depositAccountId: c.account("1130"), amountReceived: "115000", allocations: [{ invoiceId, amount: "115000" }] },
    c.accountant,
  );
  const { id: supplierId } = await createSupplier(db, { companyId: c.companyId, name: "Solar Hub BD", bin: "001122334-0101" }, c.accountant);
  const { id: billId } = await createDraftBill(
    db,
    {
      companyId: c.companyId,
      supplierId,
      supplierInvoiceNo: "M63-88",
      projectId,
      date: "2026-12-06",
      lines: [{ description: "Inverter", quantity: "1", unitPrice: "60000", vatRateId: vat.id, accountId: c.account("5100") }],
    },
    c.accountant,
  );
  await postBill(db, billId, c.companyId, c.accountant);
  await paySupplier(
    db,
    { companyId: c.companyId, supplierId, date: "2026-12-10", paidFromAccountId: c.account("1130"), allocations: [{ billId, amount: "40000" }] },
    c.accountant,
  );
  await manual("PAYMENT", "2026-12-12", "Pickup van", [
    { accountId: c.account("1510"), debit: "30000" },
    { accountId: c.account("1130"), credit: "30000" },
  ]);
  await manual("CONTRA", "2026-12-15", "Cash for the office", [
    { accountId: c.account("1110"), debit: "10000" },
    { accountId: c.account("1130"), credit: "10000" },
  ]);
  return { ...c, projectId, customerId };
}

describe("financial reports", () => {
  test("profit and loss, against the month before and for one project", async () => {
    const c = await setup();
    const pl = await profitAndLoss(db, c.companyId, DECEMBER, { compare: true });
    assert.deepEqual(pl.previousPeriod, { from: "2026-11-01", to: "2026-11-30" });
    assert.deepEqual(
      [pl.income.amount, pl.directCosts.amount, pl.grossProfit.amount, pl.operatingExpenses.amount, pl.netProfit.amount],
      ["100000.00", "60000.00", "40000.00", "15000.00", "25000.00"],
    );
    assert.deepEqual([pl.operatingExpenses.previous, pl.netProfit.previous], ["12000.00", "-12000.00"]);
    assert.deepEqual(pl.netProfit.change, { amount: "37000.00", percent: "308.3" });
    assert.deepEqual(
      pl.directCosts.groups.map((g) => [g.code, g.name, g.lines.map((l) => [l.code, l.amount])]),
      [["5000", "Direct costs", [["5100", "60000.00"]]]],
    );

    const project = await profitAndLoss(db, c.companyId, DECEMBER, { projectId: c.projectId });
    assert.deepEqual([project.income.amount, project.directCosts.amount, project.operatingExpenses.amount, project.netProfit.amount], [
      "100000.00",
      "60000.00",
      "0.00",
      "40000.00",
    ]);
    assert.equal(project.previousPeriod, null);
  });

  test("the trial balance opens with November and balances", async () => {
    const c = await setup();
    const tb = await trialBalanceReport(db, c.companyId, DECEMBER);
    assert.equal(tb.balanced, true);
    const row = (code: string) => tb.rows.find((r) => r.code === code);
    assert.deepEqual([row("1130")?.opening, row("1130")?.debit, row("1130")?.credit, row("1130")?.closing], ["488000.00", "115000.00", "80000.00", "523000.00"]);
    assert.deepEqual([row("3100")?.opening, row("3100")?.closing], ["-500000.00", "-500000.00"]);
    assert.equal(row("1210")?.closing, "0.00");
    assert.equal(tb.totals.closingDebit, tb.totals.closingCredit);
  });

  test("the balance sheet balances, with this year's profit inside equity", async () => {
    const c = await setup();
    const bs = await balanceSheet(db, c.companyId, "2026-12-31", "2026-11-30");
    assert.equal(bs.balanced, true);
    assert.deepEqual([bs.assets.amount, bs.liabilities.amount, bs.equity.amount], ["557000.00", "44000.00", "513000.00"]);
    assert.deepEqual([bs.equity.profitThisYear.amount, bs.equity.profitEarlierYears.amount, bs.equity.fiscalYear], ["13000.00", "0.00", "2026-27"]);
    assert.deepEqual([bs.assets.previous, bs.equity.previous], ["488000.00", "488000.00"]);
    const cash = bs.assets.groups.flatMap((g) => g.lines).find((l) => l.code === "1110");
    assert.deepEqual([cash?.amount, cash?.previous], ["-5000.00", "0.00"]);
  });

  test("cash flow splits each money movement by what was on the other side", async () => {
    const c = await setup();
    const cf = await cashFlow(db, c.companyId, DECEMBER);
    assert.deepEqual([cf.openingCash, cf.netChange, cf.closingCash, cf.reconciles], ["488000.00", "30000.00", "518000.00", true]);
    assert.deepEqual(
      cf.sections.map((s) => [s.section, s.lines.map((l) => [l.key, l.amount]), s.total]),
      [
        ["OPERATING", [["CUSTOMERS", "115000.00"], ["SUPPLIERS", "-40000.00"], ["EXPENSES", "-15000.00"]], "60000.00"],
        ["INVESTING", [["FIXED_ASSETS", "-30000.00"]], "-30000.00"],
        ["FINANCING", [], "0.00"],
      ],
    );
    const november = await cashFlow(db, c.companyId, { from: "2026-11-01", to: "2026-11-30" });
    assert.deepEqual(november.sections[2].lines.map((l) => [l.key, l.amount]), [["EQUITY", "500000.00"]]);
  });

  test("the general ledger runs the balance entry by entry", async () => {
    const c = await setup();
    const gl = await generalLedger(db, c.companyId, c.account("1130"), DECEMBER);
    assert.equal(gl.opening, "488000.00");
    assert.deepEqual(gl.lines.map((l) => [l.type, l.debit, l.credit, l.balance]), [
      ["RECEIPT", "115000.00", "0.00", "603000.00"],
      ["PAYMENT", "0.00", "40000.00", "563000.00"],
      ["PAYMENT", "0.00", "30000.00", "533000.00"],
      ["CONTRA", "0.00", "10000.00", "523000.00"],
    ]);
    assert.equal(gl.closing, "523000.00");
    const forCustomer = await generalLedger(db, c.companyId, c.account("1210"), DECEMBER, { partyId: c.customerId });
    assert.deepEqual([forCustomer.totals.debit, forCustomer.totals.credit, forCustomer.closing], ["115000.00", "115000.00", "0.00"]);
  });

  test("the day book lists every voucher, and expenses show their share and change", async () => {
    const c = await setup();
    const book = await dayBook(db, c.companyId, DECEMBER);
    assert.deepEqual(book.rows.map((v) => v.type), ["SALES", "PAYMENT", "RECEIPT", "PURCHASE", "PAYMENT", "PAYMENT", "CONTRA"]);
    assert.equal(book.total, "394000.00");
    const contra = await dayBook(db, c.companyId, DECEMBER, "CONTRA");
    assert.equal(contra.rows.length, 1);

    const expenses = await expensesByCategory(db, c.companyId, DECEMBER, { compare: true });
    assert.equal(expenses.total, "75000.00");
    assert.deepEqual(
      expenses.groups.map((g) => [g.code, g.total, g.share, g.lines.map((l) => [l.code, l.share, l.change?.percent ?? null])]),
      [
        ["5000", "60000.00", "80.0", [["5100", "80.0", null]]],
        ["6000", "15000.00", "20.0", [["6200", "20.0", "25.0"]]],
      ],
    );
  });

  test("reports export as spreadsheet rows", async () => {
    const c = await setup();
    const q = { ...DECEMBER, asOf: "2026-12-31", compareAsOf: null, projectId: null, partyId: null, accountId: null, type: null, compare: false };
    const pl = await reportRows(db, c.companyId, "profit-and-loss", q);
    assert.equal(pl.name, "profit-and-loss-2026-12-01-to-2026-12-31");
    assert.deepEqual(pl.rows.at(-1), [null, "Net profit before tax", "25000.00"]);
    const bs = await reportRows(db, c.companyId, "balance-sheet", q);
    assert.deepEqual(bs.rows.at(-1), [null, "Liabilities and equity", "557000.00"]);
    const gl = await reportRows(db, c.companyId, "general-ledger", { ...q, accountId: c.account("1130") });
    assert.deepEqual(gl.rows.at(-1)?.slice(-1), ["523000.00"]);
  });
});
