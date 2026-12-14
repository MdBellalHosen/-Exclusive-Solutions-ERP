import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { trialBalance } from "../../src/modules/ledger/balances.ts";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { reverseVoucher } from "../../src/modules/ledger/vouchers.ts";
import { createCustomer } from "../../src/modules/parties/customers.ts";
import { createDraftInvoice, postInvoice } from "../../src/modules/sales/invoices.ts";
import { applyAdvance, recordReceipt } from "../../src/modules/sales/receipts.ts";
import { customerBalances, openInvoices } from "../../src/modules/sales/receivables.ts";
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

/** A company with a government customer and two posted invoices of ৳1,15,000 and ৳57,500 (VAT included). */
async function setup() {
  const c = await createTestCompany();
  await db.company.update({ where: { id: c.companyId }, data: { bin: "004567891-0101" } });
  const { id: customerId } = await createCustomer(
    db,
    { companyId: c.companyId, name: "DESCO", customerType: "GOVERNMENT", withholdsVat: true, withholdsIncomeTax: true },
    c.accountant,
  );
  const vat = await db.taxRate.findFirstOrThrow({ where: { companyId: c.companyId, code: "VAT-STD" } });
  const invoice = async (date: string, price: string) => {
    const { id } = await createDraftInvoice(
      db,
      {
        companyId: c.companyId,
        customerId,
        date,
        lines: [{ description: "Rooftop solar works", quantity: "1", unitPrice: price, vatRateId: vat.id, incomeAccountId: c.account("4100") }],
      },
      c.accountant,
    );
    await postInvoice(db, id, c.companyId, c.accountant);
    return id;
  };
  const first = await invoice("2026-11-05", "100000"); // 1,15,000 with VAT
  const second = await invoice("2026-12-01", "50000"); // 57,500 with VAT
  return { ...c, customerId, first, second, bank: c.account("1130") };
}

describe("customer receipts", () => {
  test("a receipt net of VDS and AIT settles the invoice and records the tax as claimable", async () => {
    const c = await setup();
    // DESCO pays ৳1,01,200 and withholds VDS ৳11,500 (10% of value + VAT) and AIT ৳2,300.
    const receipt = await recordReceipt(
      db,
      {
        companyId: c.companyId,
        customerId: c.customerId,
        date: "2026-12-12",
        depositAccountId: c.bank,
        amountReceived: "101200",
        reference: "Cheque 778812",
        allocations: [{ invoiceId: c.first, amount: "115000", vds: "11500", ait: "2300", certificateNo: "M66-2026-0412" }],
      },
      c.accountant,
    );
    assert.equal(receipt.number, "RV-2627-00001");
    assert.equal(receipt.advance, "0.00");

    const open = await openInvoices(db, c.companyId, c.customerId);
    assert.deepEqual(open.map((invoice) => invoice.id), [c.second]);

    const tb = await trialBalance(db, c.companyId);
    const balance = (code: string) => tb.rows.find((row) => row.code === code)?.balance;
    assert.equal(balance("1130"), "101200.00");
    assert.equal(balance("1420"), "11500.00");
    assert.equal(balance("1430"), "2300.00");
    assert.equal(balance("1210"), "57500.00");
    assert.equal(tb.totalDebit, tb.totalCredit);

    const allocation = await db.allocation.findFirstOrThrow({ where: { voucherId: receipt.voucherId } });
    assert.equal(allocation.certificateNo, "M66-2026-0412");
  });

  test("money beyond the invoices is kept as an advance and can settle a later invoice", async () => {
    const c = await setup();
    const receipt = await recordReceipt(
      db,
      {
        companyId: c.companyId,
        customerId: c.customerId,
        date: "2026-12-12",
        depositAccountId: c.bank,
        amountReceived: "150000",
        allocations: [{ invoiceId: c.first, amount: "115000" }],
      },
      c.accountant,
    );
    assert.equal(receipt.advance, "35000.00");
    assert.equal((await customerBalances(db, c.companyId, c.customerId)).advances, "35000.00");

    await rejectsWith(
      applyAdvance(db, { companyId: c.companyId, customerId: c.customerId, date: "2026-12-13", allocations: [{ invoiceId: c.second, amount: "40000" }] }, c.accountant),
      "INVALID_INPUT",
      /only 35000\.00 in advances/,
    );
    await applyAdvance(
      db,
      { companyId: c.companyId, customerId: c.customerId, date: "2026-12-13", allocations: [{ invoiceId: c.second, amount: "35000" }] },
      c.accountant,
    );
    const balances = await customerBalances(db, c.companyId, c.customerId);
    assert.equal(balances.advances, "0.00");
    assert.equal(balances.receivable, "22500.00");
    assert.equal((await openInvoices(db, c.companyId, c.customerId))[0].outstanding, "22500.00");
  });

  test("over-settling, tax above the amount, other customers' invoices and assistants are refused", async () => {
    const c = await setup();
    const base = { companyId: c.companyId, customerId: c.customerId, date: "2026-12-12", depositAccountId: c.bank };

    await rejectsWith(
      recordReceipt(db, { ...base, amountReceived: "200000", allocations: [{ invoiceId: c.first, amount: "120000" }] }, c.accountant),
      "INVALID_INPUT",
      /only 115000\.00 left/,
    );
    await rejectsWith(
      recordReceipt(db, { ...base, amountReceived: "1000", allocations: [{ invoiceId: c.first, amount: "1000", vds: "900", ait: "200" }] }, c.accountant),
      "INVALID_INPUT",
      /tax withheld/,
    );
    await rejectsWith(
      recordReceipt(db, { ...base, amountReceived: "50000", allocations: [{ invoiceId: c.first, amount: "60000" }] }, c.accountant),
      "INVALID_INPUT",
      /money received plus tax withheld is only 50000\.00/,
    );
    await rejectsWith(
      recordReceipt(db, { ...base, depositAccountId: c.account("6200"), amountReceived: "100", allocations: [] }, c.accountant),
      "INVALID_INPUT",
      /cash, bank or wallet/,
    );

    const { id: otherCustomer } = await createCustomer(db, { companyId: c.companyId, name: "Other", customerType: "RESIDENTIAL" }, c.accountant);
    await rejectsWith(
      recordReceipt(db, { ...base, customerId: otherCustomer, amountReceived: "100", allocations: [{ invoiceId: c.first, amount: "100" }] }, c.accountant),
      "INVALID_INPUT",
      /not a posted invoice of this customer/,
    );
    await rejectsWith(recordReceipt(db, { ...base, amountReceived: "100", allocations: [] }, c.assistant), "NOT_ALLOWED");
  });

  test("reversing a receipt opens its invoices again", async () => {
    const c = await setup();
    const receipt = await recordReceipt(
      db,
      {
        companyId: c.companyId,
        customerId: c.customerId,
        date: "2026-12-12",
        depositAccountId: c.bank,
        amountReceived: "57500",
        allocations: [{ invoiceId: c.second, amount: "57500" }],
      },
      c.accountant,
    );
    assert.equal((await openInvoices(db, c.companyId, c.customerId)).length, 1);

    await reverseVoucher(db, receipt.voucherId, c.companyId, c.accountant, { date: "2026-12-14", reason: "Cheque bounced" });
    const open = await openInvoices(db, c.companyId, c.customerId);
    assert.deepEqual(open.map((invoice) => invoice.outstanding).sort(), ["115000.00", "57500.00"]);
    assert.equal((await customerBalances(db, c.companyId, c.customerId)).receivable, "172500.00");
  });
});
