import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { reverseVoucher } from "../../src/modules/ledger/vouchers.ts";
import { createCustomer } from "../../src/modules/parties/customers.ts";
import {
  cancelCreditNote,
  createDraftCreditNote,
  getCreditNote,
  postCreditNote,
  updateDraftCreditNote,
} from "../../src/modules/sales/credit-notes.ts";
import { createDraftInvoice, getInvoice, postInvoice } from "../../src/modules/sales/invoices.ts";
import { recordReceipt } from "../../src/modules/sales/receipts.ts";
import { customerBalances, openInvoices } from "../../src/modules/sales/receivables.ts";
import { draftCustomerRefund } from "../../src/modules/sales/refunds.ts";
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
 * A posted invoice of two lines with 15% VAT:
 *   40 panels at ৳18,500 less ৳20,000 discount = ৳7,20,000 + VAT ৳1,08,000
 *   installation ৳1,00,000 + VAT ৳15,000
 * Total ৳9,43,000.
 */
async function setup(retentionPercent?: string) {
  const c = await createTestCompany();
  await db.company.update({ where: { id: c.companyId }, data: { bin: "004567891-0101" } });
  const { id: customerId } = await createCustomer(
    db,
    { companyId: c.companyId, name: "Meghna Cold Storage", customerType: "INDUSTRIAL" },
    c.accountant,
  );
  const vat = await db.taxRate.findFirstOrThrow({ where: { companyId: c.companyId, code: "VAT-STD" } });
  const invoiceLines = [
    { description: "550 W mono panel", quantity: "40", unit: "pcs", unitPrice: "18500", discount: "20000", vatRateId: vat.id, incomeAccountId: c.account("4300") },
    { description: "Installation", quantity: "1", unitPrice: "100000", vatRateId: vat.id, incomeAccountId: c.account("4100") },
  ];
  const { id: invoiceId } = await createDraftInvoice(
    db,
    { companyId: c.companyId, customerId, date: "2026-11-20", retentionPercent, lines: invoiceLines },
    c.accountant,
  );
  await postInvoice(db, invoiceId, c.companyId, c.accountant);
  const invoice = (await getInvoice(db, c.companyId, invoiceId))!;
  const [panels, installation] = invoice.lines.map((line) => line.id);
  return { ...c, customerId, invoiceId, invoice, panels, installation };
}

async function voucherLines(voucherId: string) {
  const lines = await db.voucherLine.findMany({
    where: { voucherId },
    orderBy: { lineNo: "asc" },
    include: { account: { select: { code: true } } },
  });
  return lines.map((line) => [line.account.code, line.debit.toString(), line.credit.toString()]);
}

describe("credit notes (Mushak 6.7)", () => {
  test("goods returned reduce sales, output VAT and what the customer owes", async () => {
    const c = await setup();
    const { id } = await createDraftCreditNote(
      db,
      { companyId: c.companyId, invoiceId: c.invoiceId, date: "2026-12-05", reason: "RETURN", reasonDetail: "Damaged in transit", lines: [{ invoiceLineId: c.panels, quantity: "3" }] },
      c.assistant,
    );
    const draft = await getCreditNote(db, c.companyId, id);
    assert.deepEqual([draft?.subtotal.toString(), draft?.vatTotal.toString(), draft?.total.toString()], ["54000", "8100", "62100"]);

    await rejectsWith(postCreditNote(db, id, c.companyId, c.assistant), "NOT_ALLOWED");
    const posted = await postCreditNote(db, id, c.companyId, c.accountant);
    assert.equal(posted.number, "CN-2627-00001");
    assert.equal(posted.customerCredit, "0.00");

    const note = await getCreditNote(db, c.companyId, id);
    assert.equal(note?.mushakNumber, "CN-2627-00001");
    assert.deepEqual(await voucherLines(note!.voucher!.id), [
      ["4300", "54000", "0"],
      ["2210", "8100", "0"],
      ["1210", "0", "62100"],
    ]);
    assert.equal((await openInvoices(db, c.companyId, c.customerId))[0].outstanding, "880900.00");

    // Credit notes keep their own serial; the next invoice still follows INV-2627-00001.
    const { id: next } = await createDraftInvoice(
      db,
      { companyId: c.companyId, customerId: c.customerId, date: "2026-12-06", lines: [{ description: "Survey", quantity: "1", unitPrice: "5000", incomeAccountId: c.account("4500") }] },
      c.accountant,
    );
    assert.equal((await postInvoice(db, next, c.companyId, c.accountant)).number, "INV-2627-00002");

    // Only 37 panels are left to return, and a posted credit note cannot be reversed.
    await rejectsWith(
      createDraftCreditNote(db, { companyId: c.companyId, invoiceId: c.invoiceId, date: "2026-12-06", reason: "RETURN", lines: [{ invoiceLineId: c.panels, quantity: "38" }] }, c.accountant),
      "INVALID_INPUT",
      /Only 37.000 can still be returned/,
    );
    await rejectsWith(
      reverseVoucher(db, note!.voucher!.id, c.companyId, c.accountant, { date: "2026-12-06", reason: "Mistake" }),
      "INVALID_INPUT",
      /cannot be reversed/,
    );
  });

  test("on a paid invoice the credit comes off retention first, then becomes a credit the customer can be refunded", async () => {
    // With retention: the receivable is paid, so a ৳11,500 credit reduces the retention still held.
    const r = await setup("5"); // retention ৳47,150; receivable ৳8,95,850
    await recordReceipt(
      db,
      { companyId: r.companyId, customerId: r.customerId, date: "2026-12-01", depositAccountId: r.account("1130"), amountReceived: "895850", allocations: [{ invoiceId: r.invoiceId, amount: "895850" }] },
      r.accountant,
    );
    const { id } = await createDraftCreditNote(
      db,
      { companyId: r.companyId, invoiceId: r.invoiceId, date: "2026-12-05", reason: "PRICE_REDUCTION", lines: [{ invoiceLineId: r.installation, amount: "10000" }] },
      r.accountant,
    );
    await postCreditNote(db, id, r.companyId, r.accountant);
    assert.equal((await openInvoices(db, r.companyId, r.customerId))[0].retentionOpen, "35650.00");
    assert.equal((await customerBalances(db, r.companyId, r.customerId)).retention, "35650.00");

    // Without retention: everything is paid, so the credit is owed to the customer.
    const c = await setup();
    await recordReceipt(
      db,
      { companyId: c.companyId, customerId: c.customerId, date: "2026-12-01", depositAccountId: c.account("1130"), amountReceived: "943000", allocations: [{ invoiceId: c.invoiceId, amount: "943000" }] },
      c.accountant,
    );
    const { id: credit } = await createDraftCreditNote(
      db,
      { companyId: c.companyId, invoiceId: c.invoiceId, date: "2026-12-05", reason: "PRICE_REDUCTION", lines: [{ invoiceLineId: c.installation, amount: "10000" }] },
      c.accountant,
    );
    const posted = await postCreditNote(db, credit, c.companyId, c.accountant);
    assert.equal(posted.customerCredit, "11500.00");
    assert.equal((await customerBalances(db, c.companyId, c.customerId)).advances, "11500.00");

    await rejectsWith(
      draftCustomerRefund(db, { companyId: c.companyId, customerId: c.customerId, date: "2026-12-07", paidFromAccountId: c.account("1130"), amount: "12000" }, c.accountant),
      "INVALID_INPUT",
      /credit of only 11500.00/,
    );
    const refund = await draftCustomerRefund(
      db,
      { companyId: c.companyId, customerId: c.customerId, date: "2026-12-07", paidFromAccountId: c.account("1130"), amount: "11500", reference: "Cheque 100233" },
      c.accountant,
    );
    const voucher = await db.voucher.findUniqueOrThrow({ where: { id: refund.id } });
    assert.deepEqual([voucher.type, voucher.status], ["PAYMENT", "DRAFT"]);
    assert.deepEqual(await voucherLines(refund.id), [
      ["2110", "11500", "0"],
      ["1130", "0", "11500"],
    ]);
  });

  test("drafts are checked again when posted, and can be edited or cancelled", async () => {
    const c = await setup();
    const all = { invoiceLineId: c.installation, amount: "100000" };
    const first = await createDraftCreditNote(db, { companyId: c.companyId, invoiceId: c.invoiceId, date: "2026-12-05", reason: "CANCELLATION", lines: [all] }, c.accountant);
    const second = await createDraftCreditNote(db, { companyId: c.companyId, invoiceId: c.invoiceId, date: "2026-12-05", reason: "CANCELLATION", lines: [all] }, c.accountant);
    await postCreditNote(db, first.id, c.companyId, c.accountant);
    await rejectsWith(postCreditNote(db, second.id, c.companyId, c.accountant), "INVALID_INPUT", /credited in full/);

    await updateDraftCreditNote(
      db,
      second.id,
      { companyId: c.companyId, date: "2026-12-06", reason: "OTHER", reasonDetail: "Goodwill discount", lines: [{ invoiceLineId: c.panels, amount: "1000" }] },
      c.accountant,
    );
    assert.equal((await getCreditNote(db, c.companyId, second.id))?.total.toString(), "1150");
    await cancelCreditNote(db, second.id, c.companyId, c.accountant);
    await rejectsWith(postCreditNote(db, second.id, c.companyId, c.accountant), "INVALID_STATUS");

    await rejectsWith(
      createDraftCreditNote(db, { companyId: c.companyId, invoiceId: c.invoiceId, date: "2026-11-19", reason: "RETURN", lines: [{ invoiceLineId: c.panels, quantity: "1" }] }, c.accountant),
      "INVALID_INPUT",
      /before its invoice/,
    );
    await rejectsWith(
      createDraftCreditNote(db, { companyId: c.companyId, invoiceId: c.invoiceId, date: "2026-12-05", reason: "OTHER", lines: [{ invoiceLineId: c.panels, amount: "10" }] }, c.accountant),
      "INVALID_INPUT",
      /Describe the reason/,
    );
  });
});
