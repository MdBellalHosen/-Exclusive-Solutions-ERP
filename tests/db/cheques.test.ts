import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { bounceCheque, cancelCheque, chequesDue, clearCheque, recordCheque } from "../../src/modules/banking/cheques.ts";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { createCustomer } from "../../src/modules/parties/customers.ts";
import { createSupplier } from "../../src/modules/parties/suppliers.ts";
import { createDraftBill, postBill } from "../../src/modules/purchases/bills.ts";
import { paySupplier } from "../../src/modules/purchases/payments.ts";
import { createDraftInvoice, postInvoice } from "../../src/modules/sales/invoices.ts";
import { recordReceipt } from "../../src/modules/sales/receipts.ts";
import { openInvoices } from "../../src/modules/sales/receivables.ts";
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

async function setup() {
  const c = await createTestCompany();
  await db.company.update({ where: { id: c.companyId }, data: { bin: "004567891-0101" } });
  const { id: customerId } = await createCustomer(db, { companyId: c.companyId, name: "Green Textiles", customerType: "INDUSTRIAL" }, c.accountant);
  const { id: invoiceId } = await createDraftInvoice(
    db,
    { companyId: c.companyId, customerId, date: "2026-12-01", lines: [{ description: "Maintenance", quantity: "1", unitPrice: "10000", incomeAccountId: c.account("4400") }] },
    c.accountant,
  );
  await postInvoice(db, invoiceId, c.companyId, c.accountant);
  return { ...c, customerId, invoiceId };
}

describe("cheque register", () => {
  test("a post-dated cheque from a customer shows as due, and bouncing it reverses the receipt", async () => {
    const c = await setup();
    const receipt = await recordReceipt(
      db,
      {
        companyId: c.companyId,
        customerId: c.customerId,
        date: "2026-12-15",
        depositAccountId: c.account("1130"),
        amountReceived: "10000",
        cheque: { number: "558821", bankName: "BRAC Bank", date: "2026-12-20" },
        allocations: [{ invoiceId: c.invoiceId, amount: "10000" }],
      },
      c.accountant,
    );
    const cheque = await db.cheque.findFirstOrThrow({ where: { voucherId: receipt.voucherId } });
    assert.deepEqual(
      [cheque.direction, cheque.status, cheque.amount.toString(), cheque.partyId, cheque.bankAccountId],
      ["RECEIVED", "PENDING", "10000", c.customerId, c.account("1130")],
    );
    assert.equal((await openInvoices(db, c.companyId, c.customerId)).length, 0);

    const due = await chequesDue(db, c.companyId, "2026-12-15");
    assert.deepEqual(due.map((d) => [d.chequeNo, d.state]), [["558821", "SOON"]]);
    assert.deepEqual((await chequesDue(db, c.companyId, "2026-12-21")).map((d) => d.state), ["OVERDUE"]);
    assert.equal((await chequesDue(db, c.companyId, "2026-12-01")).length, 0);

    await rejectsWith(
      recordCheque(db, { companyId: c.companyId, direction: "RECEIVED", chequeNo: "558821", bankName: "brac bank", chequeDate: "2026-12-20", amount: "1" }, c.accountant),
      "INVALID_INPUT",
      /already in the register/,
    );

    await rejectsWith(
      bounceCheque(db, cheque.id, c.companyId, { date: "2026-12-21", reason: "Insufficient funds", reverseVoucher: true }, c.assistant),
      "NOT_ALLOWED",
    );
    const bounced = await bounceCheque(db, cheque.id, c.companyId, { date: "2026-12-21", reason: "Insufficient funds", reverseVoucher: true }, c.accountant);
    assert.match(bounced.reversal ?? "", /^JV-2627-/);
    assert.equal((await db.cheque.findUniqueOrThrow({ where: { id: cheque.id } })).status, "BOUNCED");
    assert.equal((await openInvoices(db, c.companyId, c.customerId))[0].outstanding, "10000.00");
    await rejectsWith(clearCheque(db, cheque.id, c.companyId, "2026-12-22", c.accountant), "INVALID_STATUS");
  });

  test("a cheque we issue with a supplier payment is registered and cleared", async () => {
    const c = await setup();
    const { id: supplierId } = await createSupplier(db, { companyId: c.companyId, name: "Steel Frames Ltd." }, c.accountant);
    const { id: billId } = await createDraftBill(
      db,
      { companyId: c.companyId, supplierId, date: "2026-12-01", lines: [{ description: "Frames", quantity: "1", unitPrice: "30000", accountId: c.account("5600") }] },
      c.accountant,
    );
    await postBill(db, billId, c.companyId, c.accountant);

    await rejectsWith(
      paySupplier(
        db,
        { companyId: c.companyId, supplierId, date: "2026-12-05", paidFromAccountId: c.account("1110"), cheque: { number: "000123" }, allocations: [{ billId, amount: "30000" }] },
        c.accountant,
      ),
      "INVALID_INPUT",
      /drawn on a bank account/,
    );
    const payment = await paySupplier(
      db,
      { companyId: c.companyId, supplierId, date: "2026-12-05", paidFromAccountId: c.account("1130"), cheque: { number: "000123" }, allocations: [{ billId, amount: "30000" }] },
      c.accountant,
    );
    const cheque = await db.cheque.findFirstOrThrow({ where: { voucherId: payment.voucherId } });
    assert.deepEqual(
      [cheque.direction, cheque.chequeNo, cheque.bankName, cheque.amount.toString(), cheque.partyId],
      ["ISSUED", "000123", "Bank account (main)", "30000", supplierId],
    );

    await rejectsWith(clearCheque(db, cheque.id, c.companyId, "2026-12-04", c.accountant), "INVALID_INPUT", /before the date written/);
    await clearCheque(db, cheque.id, c.companyId, "2026-12-07", c.accountant);
    const cleared = await db.cheque.findUniqueOrThrow({ where: { id: cheque.id } });
    assert.equal(cleared.status, "CLEARED");
  });

  test("cheques entered by hand; a spoiled cheque is cancelled with a reason", async () => {
    const c = await setup();
    const { id } = await recordCheque(
      db,
      { companyId: c.companyId, direction: "ISSUED", chequeNo: "000124", bankName: "City Bank", chequeDate: "2026-12-10", amount: "5000", bankAccountId: c.account("1130") },
      c.assistant,
    );
    await rejectsWith(cancelCheque(db, id, c.companyId, " ", c.accountant), "INVALID_INPUT", /why/);
    await cancelCheque(db, id, c.companyId, "Spoiled leaf", c.accountant);
    assert.equal((await db.cheque.findUniqueOrThrow({ where: { id } })).status, "CANCELLED");
    await rejectsWith(
      recordCheque(db, { companyId: c.companyId, direction: "ISSUED", chequeNo: "000125", bankName: "City Bank", chequeDate: "2026-12-10", amount: "5000", bankAccountId: c.account("1110") }, c.accountant),
      "INVALID_INPUT",
      /our bank accounts/,
    );
  });
});
