import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { postOpeningBalances, postVoucher, reverseVoucher } from "../../src/modules/ledger/vouchers.ts";
import { createEmployee } from "../../src/modules/expenses/employees.ts";
import { createCustomer } from "../../src/modules/parties/customers.ts";
import { createSupplier } from "../../src/modules/parties/suppliers.ts";
import { createProject } from "../../src/modules/projects/projects.ts";
import { paySupplier } from "../../src/modules/purchases/payments.ts";
import { receivablesDue } from "../../src/modules/reports/dashboard.ts";
import { trialBalanceReport } from "../../src/modules/reports/statements.ts";
import { createDraftCreditNote } from "../../src/modules/sales/credit-notes.ts";
import { recordReceipt } from "../../src/modules/sales/receipts.ts";
import { retentionSchedule } from "../../src/modules/sales/reports.ts";
import {
  openingStatus,
  recordOpeningAdvance,
  recordOpeningBill,
  recordOpeningInvoice,
  removeOpeningEntry,
} from "../../src/modules/setup/opening-documents.ts";
import { salesBook } from "../../src/modules/tax/books.ts";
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

const GO_LIVE = "2026-07-01";

/**
 * At go-live: Meghna owes ৳2,30,000 on an old invoice plus ৳50,000 retention; Dhaka Cable is owed
 * ৳1,15,000; Jinko is owed USD 2,000 booked at ৳118.50; Padma paid a ৳40,000 advance; we paid Dhaka
 * Cable ৳25,000 ahead; Sumon holds ৳5,000 petty cash and Rina is owed ৳1,500.
 */
async function setup() {
  const c = await createTestCompany();
  const { id: meghna } = await createCustomer(db, { companyId: c.companyId, name: "Meghna Dyeing", customerType: "INDUSTRIAL" }, c.accountant);
  const { id: padma } = await createCustomer(db, { companyId: c.companyId, name: "Padma Garments", customerType: "INDUSTRIAL" }, c.accountant);
  const { id: cable } = await createSupplier(db, { companyId: c.companyId, name: "Dhaka Cable Co" }, c.accountant);
  const { id: jinko } = await createSupplier(db, { companyId: c.companyId, name: "Jinko Solar", isForeign: true, currency: "USD" }, c.accountant);
  const { id: sumon } = await createEmployee(db, { companyId: c.companyId, name: "Sumon Mia" }, c.accountant);
  const { id: rina } = await createEmployee(db, { companyId: c.companyId, name: "Rina Akter" }, c.accountant);
  const { id: projectId } = await createProject(
    db,
    { companyId: c.companyId, code: "PRJ-1", name: "1 MW rooftop", customerId: meghna, type: "ROOFTOP", status: "COMMISSIONED", contractValue: "5000000", commissioningDate: "2026-04-01", defectLiabilityMonths: "12" },
    c.accountant,
  );

  const { id: invoiceId } = await recordOpeningInvoice(
    db,
    { companyId: c.companyId, goLiveDate: GO_LIVE, customerId: meghna, number: "INV-0912", date: "2026-05-20", dueDate: "2026-06-19", amount: "2,30,000", retention: "50000", projectId },
    c.accountant,
  );
  const { id: cableBill } = await recordOpeningBill(
    db,
    { companyId: c.companyId, goLiveDate: GO_LIVE, supplierId: cable, number: "DCC-77", date: "2026-06-10", amount: "115000" },
    c.accountant,
  );
  const { id: jinkoBill } = await recordOpeningBill(
    db,
    { companyId: c.companyId, goLiveDate: GO_LIVE, supplierId: jinko, number: "PI-55", date: "2026-06-01", amount: "", foreignAmount: "2000", fxRate: "118.50" },
    c.accountant,
  );
  await recordOpeningAdvance(db, { companyId: c.companyId, goLiveDate: GO_LIVE, kind: "CUSTOMER", partyId: padma, amount: "40000" }, c.accountant);
  const supplierAdvance = await recordOpeningAdvance(db, { companyId: c.companyId, goLiveDate: GO_LIVE, kind: "SUPPLIER", partyId: cable, amount: "25000" }, c.accountant);
  await recordOpeningAdvance(db, { companyId: c.companyId, goLiveDate: GO_LIVE, kind: "STAFF", partyId: sumon, amount: "5000", note: "Site petty cash" }, c.accountant);
  await recordOpeningAdvance(db, { companyId: c.companyId, goLiveDate: GO_LIVE, kind: "STAFF", partyId: rina, amount: "-1500" }, c.accountant);
  return { ...c, meghna, padma, cable, jinko, sumon, rina, projectId, invoiceId, cableBill, jinkoBill, supplierAdvance };
}

describe("opening documents", () => {
  test("each balance lands on its party, and the account journal clears 3900 to zero", async () => {
    const c = await setup();
    let status = await openingStatus(db, c.companyId);
    // Bills 1,15,000 + 2,37,000, customer advance 40,000 and Rina's 1,500, less the invoice 2,80,000,
    // supplier advance 25,000 and Sumon's 5,000.
    assert.equal(status.clearingBalance, "83500.00");
    assert.deepEqual([status.totals.invoices, status.totals.bills, status.invoices.length, status.bills.length, status.advances.length], ["280000.00", "352000.00", 1, 2, 4]);

    // The account journal cannot take party balances…
    await rejectsWith(
      postOpeningBalances(
        db,
        { companyId: c.companyId, date: GO_LIVE, lines: [{ accountId: c.account("1210"), debit: "1000" }, { accountId: c.account("3100"), credit: "1000" }] },
        c.admin,
      ),
      "INVALID_ACCOUNT",
      /1210 .* kept per customer/,
    );
    // …but carries the documents' total through 3900.
    await postOpeningBalances(
      db,
      {
        companyId: c.companyId,
        date: GO_LIVE,
        lines: [
          { accountId: c.account("1130"), debit: "600000" },
          { accountId: c.account("3900"), credit: "83500" },
          { accountId: c.account("3100"), credit: "516500" },
        ],
      },
      c.admin,
    );
    status = await openingStatus(db, c.companyId);
    assert.equal(status.clearingBalance, "0.00");

    const tb = await trialBalanceReport(db, c.companyId, { from: GO_LIVE, to: GO_LIVE });
    assert.equal(tb.balanced, true);
    const closing = (code: string) => tb.rows.find((r) => r.code === code)?.closing ?? "0.00";
    assert.deepEqual(
      ["1210", "1220", "2100", "2110", "1310", "1230", "3900"].map(closing),
      ["230000.00", "50000.00", "-352000.00", "-40000.00", "25000.00", "3500.00", "0.00"],
    );
  });

  test("old invoices age by their own dates and take receipts; retention waits for its release", async () => {
    const c = await setup();
    const due = await receivablesDue(db, c.companyId, "2026-07-05");
    assert.deepEqual([due.overdue, due.items[0]?.number], ["230000.00", "OB-INV-0912"]);

    await recordReceipt(
      db,
      { companyId: c.companyId, customerId: c.meghna, date: "2026-07-10", depositAccountId: c.account("1130"), amountReceived: "230000", allocations: [{ invoiceId: c.invoiceId, amount: "230000" }] },
      c.accountant,
    );
    const after = await receivablesDue(db, c.companyId, "2026-07-12");
    assert.equal(after.overdue, "0.00");
    const retention = await retentionSchedule(db, c.companyId, "2026-07-12");
    assert.deepEqual(retention.rows.map((r) => [r.number, r.open, r.dueDate]), [["OB-INV-0912", "50000.00", "2027-04-01"]]);

    // It is not a sale of this system, and cannot be credited or removed once paid against.
    assert.deepEqual((await salesBook(db, c.companyId, "2026-05-01", "2026-07-31")).rows, []);
    const line = await db.invoiceLine.findFirstOrThrow({ where: { invoiceId: c.invoiceId } });
    await rejectsWith(
      createDraftCreditNote(
        db,
        { companyId: c.companyId, invoiceId: c.invoiceId, date: "2026-07-15", reason: "PRICE_REDUCTION", lines: [{ invoiceLineId: line.id, amount: "1000" }] },
        c.accountant,
      ),
      "INVALID_INPUT",
      /old books/,
    );
    const invoice = await db.invoice.findUniqueOrThrow({ where: { id: c.invoiceId } });
    await rejectsWith(removeOpeningEntry(db, invoice.voucherId!, c.companyId, c.accountant), "INVALID_INPUT", /already been received or paid/);
    await rejectsWith(reverseVoucher(db, invoice.voucherId!, c.companyId, c.accountant, { date: GO_LIVE, reason: "test" }), "INVALID_INPUT", /Opening balances page/);
  });

  test("a foreign bill keeps its booked rate, so paying it posts the exchange loss", async () => {
    const c = await setup();
    const bill = await db.bill.findUniqueOrThrow({ where: { id: c.jinkoBill } });
    assert.deepEqual([bill.currency, bill.foreignTotal?.toString(), bill.total.toString(), bill.isOpening], ["USD", "2000", "237000", true]);
    const payment = await paySupplier(
      db,
      { companyId: c.companyId, supplierId: c.jinko, date: "2026-07-20", paidFromAccountId: c.account("1130"), fxRate: "120", allocations: [{ billId: c.jinkoBill, amount: "2000" }] },
      c.accountant,
    );
    await postVoucher(db, payment.voucherId, c.companyId, c.admin);
    const loss = await db.ledgerEntry.findFirst({ where: { voucherId: payment.voucherId, accountId: c.account("6910") } });
    assert.equal(loss?.debit.toString(), "3000");
  });

  test("a mistaken entry is removed while nothing is settled, and only accounts staff enter them", async () => {
    const c = await setup();
    await removeOpeningEntry(db, c.supplierAdvance.voucherId, c.companyId, c.accountant);
    const status = await openingStatus(db, c.companyId);
    assert.equal(status.advances.length, 3);
    assert.equal(status.clearingBalance, "108500.00");

    const bill = await db.bill.findUniqueOrThrow({ where: { id: c.cableBill } });
    await removeOpeningEntry(db, bill.voucherId!, c.companyId, c.accountant);
    assert.equal((await db.bill.findUniqueOrThrow({ where: { id: c.cableBill } })).status, "CANCELLED");
    // Removed, the old number is free to enter again with the right amount; twice is refused.
    await recordOpeningBill(db, { companyId: c.companyId, goLiveDate: GO_LIVE, supplierId: c.cable, number: "DCC-77", date: "2026-06-10", amount: "110000" }, c.accountant);
    await rejectsWith(
      recordOpeningBill(db, { companyId: c.companyId, goLiveDate: GO_LIVE, supplierId: c.cable, number: "DCC-77", date: "2026-06-10", amount: "110000" }, c.accountant),
      "INVALID_INPUT",
      /already brought forward/,
    );
    assert.equal((await openingStatus(db, c.companyId)).clearingBalance, "103500.00");

    await rejectsWith(
      recordOpeningInvoice(db, { companyId: c.companyId, goLiveDate: GO_LIVE, customerId: c.meghna, number: "INV-1", date: "2026-06-01", amount: "100" }, c.assistant),
      "NOT_ALLOWED",
    );
    await rejectsWith(
      recordOpeningInvoice(db, { companyId: c.companyId, goLiveDate: GO_LIVE, customerId: c.meghna, number: "INV-2", date: "2026-07-05", amount: "100" }, c.accountant),
      "INVALID_INPUT",
      /before the go-live date/,
    );
    await rejectsWith(
      recordOpeningAdvance(db, { companyId: c.companyId, goLiveDate: GO_LIVE, kind: "CUSTOMER", partyId: c.padma, amount: "-5" }, c.accountant),
      "INVALID_INPUT",
      /negative/,
    );
  });
});
