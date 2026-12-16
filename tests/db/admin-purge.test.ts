import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { clearAllEntries, purgeRecord } from "../../src/modules/admin/purge.ts";
import { checkBooks } from "../../src/modules/ledger/integrity.ts";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { createDraftVoucher, postVoucher, reverseVoucher } from "../../src/modules/ledger/vouchers.ts";
import { createCustomer } from "../../src/modules/parties/customers.ts";
import { createSupplier } from "../../src/modules/parties/suppliers.ts";
import { createDraftBill, postBill } from "../../src/modules/purchases/bills.ts";
import { createDraftCreditNote, postCreditNote } from "../../src/modules/sales/credit-notes.ts";
import { createDraftInvoice, postInvoice } from "../../src/modules/sales/invoices.ts";
import { recordReceipt } from "../../src/modules/sales/receipts.ts";
import { createTestCompany, db } from "./helpers.ts";

after(async () => {
  await db.$disconnect();
});

async function rejectsWith(promise: Promise<unknown>, code: LedgerErrorCode) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof LedgerError, `expected a LedgerError, got ${String(error)}`);
    assert.equal(error.code, code, error.message);
    return true;
  });
}

async function assertBooksHealthy(companyId: string) {
  const books = await checkBooks(db, companyId);
  assert.deepEqual(books.problems, [], "the books still balance and the monthly totals match the ledger");
}

async function rentVoucher(c: Awaited<ReturnType<typeof createTestCompany>>, amount = "30000") {
  const { id } = await createDraftVoucher(
    db,
    {
      companyId: c.companyId,
      type: "PAYMENT",
      date: "2026-12-10",
      narration: "Office rent",
      lines: [
        { accountId: c.account("6200"), debit: amount },
        { accountId: c.account("1110"), credit: amount },
      ],
    },
    c.accountant,
  );
  await postVoucher(db, id, c.companyId, c.accountant);
  return id;
}

describe("Admin deletes a posted record completely", () => {
  test("a posted voucher and its reversal are removed; only an Admin may do it", async () => {
    const c = await createTestCompany();
    const keep = await rentVoucher(c, "1000");
    const id = await rentVoucher(c);
    await reverseVoucher(db, id, c.companyId, c.accountant, { date: "2026-12-11", reason: "Wrong month" });

    await rejectsWith(purgeRecord(db, "voucher", id, c.companyId, c.accountant), "NOT_ALLOWED");
    await purgeRecord(db, "voucher", id, c.companyId, c.admin);

    assert.equal(await db.voucher.count({ where: { companyId: c.companyId } }), 1);
    assert.equal(await db.voucher.count({ where: { id: keep } }), 1);
    assert.equal(await db.ledgerEntry.count({ where: { companyId: c.companyId } }), 2);
    await assertBooksHealthy(c.companyId);
    const audit = await db.auditLog.findFirst({ where: { entityId: id, action: "DELETE" } });
    assert.ok(audit, "the delete is in the audit trail");
  });

  test("a paid invoice with a credit note is removed; the receipt stays as an unmatched payment", async () => {
    const c = await createTestCompany();
    await db.company.update({ where: { id: c.companyId }, data: { bin: "004567891-0101" } });
    const { id: customerId } = await createCustomer(db, { companyId: c.companyId, name: "Home owner", customerType: "RESIDENTIAL" }, c.accountant);
    const { id: invoiceId } = await createDraftInvoice(
      db,
      { companyId: c.companyId, customerId, date: "2026-12-01", lines: [{ description: "Survey", quantity: "2", unitPrice: "10000", incomeAccountId: c.account("4500") }] },
      c.accountant,
    );
    await postInvoice(db, invoiceId, c.companyId, c.accountant);
    const invoiceLine = await db.invoiceLine.findFirstOrThrow({ where: { invoiceId } });
    const { id: creditNoteId } = await createDraftCreditNote(
      db,
      { companyId: c.companyId, invoiceId, date: "2026-12-02", reason: "RETURN", lines: [{ invoiceLineId: invoiceLine.id, quantity: "1" }] },
      c.accountant,
    );
    await postCreditNote(db, creditNoteId, c.companyId, c.accountant);
    const receipt = await recordReceipt(
      db,
      { companyId: c.companyId, customerId, date: "2026-12-03", depositAccountId: c.account("1140"), amountReceived: "10000", allocations: [{ invoiceId, amount: "10000" }] },
      c.accountant,
    );

    await purgeRecord(db, "invoice", invoiceId, c.companyId, c.admin);

    assert.equal(await db.invoice.count({ where: { id: invoiceId } }), 0);
    assert.equal(await db.creditNote.count({ where: { id: creditNoteId } }), 0);
    assert.equal(await db.allocation.count({ where: { companyId: c.companyId } }), 0);
    assert.equal(await db.voucher.count({ where: { id: receipt.voucherId } }), 1, "the money received is still in the books");
    assert.equal(await db.voucher.count({ where: { companyId: c.companyId } }), 1);
    await assertBooksHealthy(c.companyId);
  });

  test("deleting a bill's voucher deletes the bill with it", async () => {
    const c = await createTestCompany();
    const { id: supplierId } = await createSupplier(db, { companyId: c.companyId, name: "Local Hardware" }, c.accountant);
    const { id: billId } = await createDraftBill(
      db,
      { companyId: c.companyId, supplierId, date: "2026-12-01", lines: [{ description: "Bolts", quantity: "1", unitPrice: "20000", accountId: c.account("5600") }] },
      c.accountant,
    );
    await postBill(db, billId, c.companyId, c.accountant);
    const { voucherId } = await db.bill.findUniqueOrThrow({ where: { id: billId } });

    await purgeRecord(db, "voucher", voucherId!, c.companyId, c.admin);

    assert.equal(await db.bill.count({ where: { id: billId } }), 0);
    assert.equal(await db.ledgerEntry.count({ where: { companyId: c.companyId } }), 0);
    await assertBooksHealthy(c.companyId);
  });

  test("outside an Admin delete the ledger is still insert-only", async () => {
    const c = await createTestCompany();
    const id = await rentVoucher(c);
    await assert.rejects(db.ledgerEntry.deleteMany({ where: { voucherId: id } }), /insert-only/);
    assert.equal(await db.ledgerEntry.count({ where: { voucherId: id } }), 2);
  });
});

describe("Admin clears all entries", () => {
  test("every transaction goes, numbering restarts, the chart of accounts and users stay", async () => {
    const c = await createTestCompany();
    const other = await createTestCompany();
    const otherVoucher = await rentVoucher(other);
    await rentVoucher(c);
    await rentVoucher(c);
    await db.company.update({ where: { id: c.companyId }, data: { bin: "004567891-0101" } });
    const { id: customerId } = await createCustomer(db, { companyId: c.companyId, name: "Home owner", customerType: "RESIDENTIAL" }, c.accountant);
    const { id: invoiceId } = await createDraftInvoice(
      db,
      { companyId: c.companyId, customerId, date: "2026-12-01", lines: [{ description: "Survey", quantity: "1", unitPrice: "10000", incomeAccountId: c.account("4500") }] },
      c.accountant,
    );
    await postInvoice(db, invoiceId, c.companyId, c.accountant);
    const accounts = await db.account.count({ where: { companyId: c.companyId } });

    await rejectsWith(clearAllEntries(db, c.companyId, c.admin, { parties: false, projects: false }, "clear"), "INVALID_INPUT");
    await rejectsWith(clearAllEntries(db, c.companyId, c.accountant, { parties: false, projects: false }, "CLEAR"), "NOT_ALLOWED");
    await clearAllEntries(db, c.companyId, c.admin, { parties: false, projects: false }, "CLEAR");

    assert.equal(await db.voucher.count({ where: { companyId: c.companyId } }), 0);
    assert.equal(await db.invoice.count({ where: { companyId: c.companyId } }), 0);
    assert.equal(await db.ledgerEntry.count({ where: { companyId: c.companyId } }), 0);
    assert.equal(await db.monthlyBalance.count({ where: { companyId: c.companyId } }), 0);
    assert.equal(await db.party.count({ where: { id: customerId } }), 1, "customers stay unless asked");
    assert.equal(await db.account.count({ where: { companyId: c.companyId } }), accounts);
    assert.equal(await db.voucher.count({ where: { id: otherVoucher } }), 1, "another company's books are not touched");
    await assertBooksHealthy(c.companyId);

    const fresh = await rentVoucher(c);
    const { number } = await db.voucher.findUniqueOrThrow({ where: { id: fresh } });
    assert.match(number ?? "", /-0*1$/, "numbering starts again");

    await clearAllEntries(db, c.companyId, c.admin, { parties: true, projects: true }, "CLEAR");
    assert.equal(await db.party.count({ where: { companyId: c.companyId } }), 0);
  });
});
