import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { postVoucher, reverseVoucher } from "../../src/modules/ledger/vouchers.ts";
import { createSupplier } from "../../src/modules/parties/suppliers.ts";
import { createDraftBill, postBill } from "../../src/modules/purchases/bills.ts";
import { openBills, supplierBalances } from "../../src/modules/purchases/payables.ts";
import { paySupplier } from "../../src/modules/purchases/payments.ts";
import { addTaxRate } from "../../src/modules/setup/tax-rates.ts";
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

async function voucherLines(voucherId: string) {
  const lines = await db.voucherLine.findMany({
    where: { voucherId },
    orderBy: { lineNo: "asc" },
    include: { account: { select: { code: true } } },
  });
  return lines.map((line) => [line.account.code, line.debit.toString(), line.credit.toString()]);
}

/** A construction firm (VDS 10%, TDS 5%) with a posted bill of ৳1,00,000 + 10% VAT = ৳1,10,000. */
async function local() {
  const c = await createTestCompany();
  await addTaxRate(db, { companyId: c.companyId, code: "TDS-CONTRACT", name: "Contractor", kind: "TDS", rate: "5", effectiveFrom: "2026-07-01" }, c.admin);
  await addTaxRate(db, { companyId: c.companyId, code: "VAT-10", name: "VAT 10%", kind: "VAT", rate: "10", effectiveFrom: "2026-07-01" }, c.admin);
  const vat10 = await db.taxRate.findFirstOrThrow({ where: { companyId: c.companyId, code: "VAT-10" } });
  const { id: supplierId } = await createSupplier(
    db,
    { companyId: c.companyId, name: "Bengal Civil Works", bin: "002345678-0102", vdsRateCode: "VDS-S004", tdsRateCode: "TDS-CONTRACT" },
    c.accountant,
  );
  const { id: billId } = await createDraftBill(
    db,
    {
      companyId: c.companyId,
      supplierId,
      supplierInvoiceNo: "M63-771",
      date: "2026-12-01",
      lines: [{ description: "Roof structure civil works", quantity: "1", unitPrice: "100000", vatRateId: vat10.id, accountId: c.account("5400") }],
    },
    c.accountant,
  );
  await postBill(db, billId, c.companyId, c.accountant);
  const pay = (allocation: { amount: string; vds?: string | null; tds?: string | null }, actor = c.accountant) =>
    paySupplier(
      db,
      { companyId: c.companyId, supplierId, date: "2026-12-14", paidFromAccountId: c.account("1130"), reference: "Cheque 501", allocations: [{ billId, ...allocation }] },
      actor,
    );
  return { ...c, supplierId, billId, pay };
}

describe("supplier payments", () => {
  test("VDS and TDS are withheld, the payment waits for an Admin above the limit, and posting issues Mushak 6.6", async () => {
    const c = await local();
    const first = await c.pay({ amount: "110000" });
    assert.equal(first.status, "SUBMITTED");
    assert.match(first.message, /approval/);
    const second = await c.pay({ amount: "110000" }); // a duplicate, also waiting

    await postVoucher(db, first.voucherId, c.companyId, c.admin);
    assert.deepEqual(await voucherLines(first.voucherId), [
      ["2100", "110000", "0"],
      ["1130", "0", "95000"],
      ["2220", "0", "10000"],
      ["2230", "0", "5000"],
    ]);
    const certificate = await db.vdsCertificate.findUniqueOrThrow({ where: { voucherId: first.voucherId } });
    assert.deepEqual([certificate.number, certificate.amount.toString(), certificate.supplierId], ["VDS-2627-00001", "10000", c.supplierId]);
    assert.equal((await openBills(db, c.companyId, c.supplierId)).length, 0);
    assert.equal((await supplierBalances(db, c.companyId, c.supplierId)).payable, "0.00");

    // The duplicate cannot be posted: nothing is left to pay.
    await rejectsWith(postVoucher(db, second.voucherId, c.companyId, c.admin), "INVALID_INPUT", /has only 0.00 left to pay/);

    // Reversing the payment (a cheque that bounced) opens the bill again.
    await reverseVoucher(db, first.voucherId, c.companyId, c.accountant, { date: "2026-12-14", reason: "Cheque bounced" });
    assert.equal((await openBills(db, c.companyId, c.supplierId))[0].bdtLeft, "110000.00");
  });

  test("small payments post at once; tax withheld can be changed; overpaying is refused", async () => {
    const c = await local();
    const part = await c.pay({ amount: "22000", vds: "0", tds: "0" });
    assert.equal(part.status, "POSTED");
    assert.match(part.number ?? "", /^PV-2627-/);
    assert.equal(await db.vdsCertificate.count({ where: { voucherId: part.voucherId } }), 0);
    assert.equal((await openBills(db, c.companyId, c.supplierId))[0].bdtLeft, "88000.00");

    await rejectsWith(c.pay({ amount: "88000.01" }), "INVALID_INPUT", /only 88000.00 left/);
    await rejectsWith(c.pay({ amount: "1000", vds: "800", tds: "300" }), "INVALID_INPUT", /more than the amount settled/);

    const assistant = await c.pay({ amount: "1000", vds: "0", tds: "0" }, c.assistant);
    assert.equal(assistant.status, "SUBMITTED");
  });

  test("a foreign bill: LC margin paid ahead, part paid at a weaker Taka, the rest set off at a stronger one", async () => {
    const c = await createTestCompany();
    const { id: supplierId } = await createSupplier(db, { companyId: c.companyId, name: "Jinko Solar Co., Ltd.", isForeign: true, currency: "USD" }, c.accountant);
    const { id: billId } = await createDraftBill(
      db,
      {
        companyId: c.companyId,
        supplierId,
        supplierInvoiceNo: "PI-2026-118",
        date: "2026-12-01",
        fxRate: "122.4175",
        lines: [{ description: "580 W panels", quantity: "620", unitPrice: "68.25", accountId: c.account("5100") }],
      },
      c.accountant,
    );
    await postBill(db, billId, c.companyId, c.accountant); // USD 42,315 = ৳51,80,096.51
    const base = { companyId: c.companyId, supplierId, date: "2026-12-14" };

    // LC margin of ৳40,00,000 paid ahead from the bank.
    const margin = await paySupplier(
      db,
      { ...base, paidFromAccountId: c.account("1130"), advance: "4000000", advanceAccountId: c.account("1320"), allocations: [] },
      c.accountant,
    );
    await postVoucher(db, margin.voucherId, c.companyId, c.admin);
    assert.equal((await supplierBalances(db, c.companyId, supplierId)).lcMargin, "4000000.00");

    await rejectsWith(
      paySupplier(db, { ...base, paidFromAccountId: c.account("1130"), allocations: [{ billId, amount: "10000" }] }, c.accountant),
      "INVALID_INPUT",
      /exchange rate: Taka per USD/,
    );
    await rejectsWith(
      paySupplier(db, { ...base, paidFromAccountId: c.account("1130"), fxRate: "123", allocations: [{ billId, amount: "10000", vds: "5" }] }, c.accountant),
      "INVALID_INPUT",
      /not withheld here from a foreign supplier/,
    );

    // USD 10,000 paid by TT at ৳123: ৳12,30,000 paid, ৳12,24,175 cleared, ৳5,825 loss.
    const tt = await paySupplier(
      db,
      { ...base, paidFromAccountId: c.account("1130"), fxRate: "123", allocations: [{ billId, amount: "10000" }] },
      c.accountant,
    );
    await postVoucher(db, tt.voucherId, c.companyId, c.admin);
    assert.deepEqual(await voucherLines(tt.voucherId), [
      ["2100", "1224175", "0"],
      ["6910", "5825", "0"],
      ["1130", "0", "1230000"],
    ]);

    // The remaining USD 32,315 set off from the LC margin at ৳121.50: a journal, posted at once, with a gain.
    const setOff = await paySupplier(
      db,
      { ...base, paidFromAccountId: c.account("1320"), fxRate: "121.5", allocations: [{ billId, amount: "32315" }] },
      c.accountant,
    );
    assert.equal(setOff.status, "POSTED");
    assert.match(setOff.number ?? "", /^JV-2627-/);
    assert.deepEqual(await voucherLines(setOff.voucherId), [
      ["2100", "3955921.51", "0"],
      ["1320", "0", "3926272.5"],
      ["4910", "0", "29649.01"],
    ]);
    assert.equal((await openBills(db, c.companyId, supplierId)).length, 0);
    const balances = await supplierBalances(db, c.companyId, supplierId);
    assert.deepEqual([balances.payable, balances.lcMargin], ["0.00", "73727.50"]);

    await rejectsWith(
      paySupplier(db, { ...base, paidFromAccountId: c.account("1320"), advance: "100", allocations: [] }, c.accountant),
      "INVALID_INPUT",
      /cannot be paid out of another advance/,
    );
  });
});
