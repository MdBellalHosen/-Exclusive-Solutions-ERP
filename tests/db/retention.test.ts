import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { reverseVoucher } from "../../src/modules/ledger/vouchers.ts";
import { createCustomer } from "../../src/modules/parties/customers.ts";
import { createProject } from "../../src/modules/projects/projects.ts";
import { createDraftInvoice, postInvoice } from "../../src/modules/sales/invoices.ts";
import { recordReceipt } from "../../src/modules/sales/receipts.ts";
import { customerBalances, openInvoices } from "../../src/modules/sales/receivables.ts";
import { retentionSchedule } from "../../src/modules/sales/reports.ts";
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

/** A commissioned project whose 12-month defect liability ended on 1 December 2026, and one invoice with 5% retention. */
async function setup() {
  const c = await createTestCompany();
  await db.company.update({ where: { id: c.companyId }, data: { bin: "004567891-0101" } });
  const { id: customerId } = await createCustomer(
    db,
    { companyId: c.companyId, name: "Rangpur Agro", customerType: "INDUSTRIAL" },
    c.accountant,
  );
  const { id: projectId } = await createProject(
    db,
    {
      companyId: c.companyId,
      code: "PRJ-2025-031",
      name: "250 kW rooftop, Rangpur",
      customerId,
      type: "ROOFTOP",
      status: "COMMISSIONED",
      contractValue: "100000",
      retentionPercent: "5",
      defectLiabilityMonths: "12",
      commissioningDate: "2025-12-01",
    },
    c.accountant,
  );
  const vat = await db.taxRate.findFirstOrThrow({ where: { companyId: c.companyId, code: "VAT-STD" } });
  const { id: invoiceId } = await createDraftInvoice(
    db,
    {
      companyId: c.companyId,
      customerId,
      projectId,
      date: "2026-11-05",
      retentionPercent: "5",
      lines: [{ description: "Rooftop solar works", quantity: "1", unitPrice: "100000", vatRateId: vat.id, incomeAccountId: c.account("4100") }],
    },
    c.accountant,
  );
  await postInvoice(db, invoiceId, c.companyId, c.accountant); // 1,15,000: 1,09,250 receivable + 5,750 retention
  const receipt = (amountReceived: string, allocation: { amount?: string; retention?: string }) =>
    recordReceipt(
      db,
      {
        companyId: c.companyId,
        customerId,
        date: "2026-12-14",
        depositAccountId: c.account("1130"),
        amountReceived,
        allocations: [{ invoiceId, amount: allocation.amount ?? "", retention: allocation.retention }],
      },
      c.accountant,
    );
  return { ...c, customerId, projectId, invoiceId, receipt };
}

describe("retention", () => {
  test("stays open after the invoice is paid and shows when it falls due", async () => {
    const c = await setup();
    await c.receipt("109250", { amount: "109250" });

    const open = await openInvoices(db, c.companyId, c.customerId);
    assert.deepEqual(
      open.map((invoice) => [invoice.outstanding, invoice.retentionHeld, invoice.retentionOpen]),
      [["0.00", "5750.00", "5750.00"]],
    );

    const schedule = await retentionSchedule(db, c.companyId, "2026-12-14");
    assert.deepEqual(
      schedule.rows.map((row) => [row.project, row.open, row.dueDate, row.due]),
      [["PRJ-2025-031", "5750.00", "2026-12-01", true]],
    );
    assert.equal(schedule.dueNow, "5750.00");
    assert.equal((await retentionSchedule(db, c.companyId, "2026-11-30")).dueNow, "0.00");
  });

  test("a receipt collects retention into the bank and clears the retention receivable", async () => {
    const c = await setup();
    await c.receipt("109250", { amount: "109250" });
    await rejectsWith(c.receipt("6000", { retention: "6000" }), "INVALID_INPUT", /only 5750.00 of retention/);

    const collected = await c.receipt("5750", { retention: "5750" });
    const voucher = await db.voucher.findUniqueOrThrow({
      where: { id: collected.voucherId },
      include: { lines: { orderBy: { lineNo: "asc" }, include: { account: { select: { code: true } } } }, allocations: true },
    });
    assert.deepEqual(
      voucher.lines.map((line) => [line.account.code, line.debit.toString(), line.credit.toString(), line.projectId]),
      [
        ["1130", "5750", "0", null],
        ["1220", "0", "5750", c.projectId],
      ],
    );
    assert.equal(voucher.allocations[0].amount.toString(), "0");
    assert.equal(voucher.allocations[0].retentionAmount.toString(), "5750");

    assert.equal((await customerBalances(db, c.companyId, c.customerId)).retention, "0.00");
    assert.equal((await openInvoices(db, c.companyId, c.customerId)).length, 0);
    assert.equal((await retentionSchedule(db, c.companyId, "2026-12-14")).rows.length, 0);

    // Reversing the receipt (say the cheque bounced) puts the retention back.
    await reverseVoucher(db, collected.voucherId, c.companyId, c.accountant, { date: "2026-12-14", reason: "Cheque bounced" });
    assert.equal((await openInvoices(db, c.companyId, c.customerId))[0].retentionOpen, "5750.00");
    assert.equal((await customerBalances(db, c.companyId, c.customerId)).retention, "5750.00");
  });

  test("one receipt can settle the receivable and the retention together", async () => {
    const c = await setup();
    const receipt = await c.receipt("115000", { amount: "109250", retention: "5750" });
    assert.equal(receipt.advance, "0.00");
    const balances = await customerBalances(db, c.companyId, c.customerId);
    assert.deepEqual([balances.receivable, balances.retention, balances.advances], ["0.00", "0.00", "0.00"]);
  });
});
