import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { reverseVoucher } from "../../src/modules/ledger/vouchers.ts";
import { createSupplier } from "../../src/modules/parties/suppliers.ts";
import { createProject, updateProject } from "../../src/modules/projects/projects.ts";
import { cancelBill, createDraftBill, getBill, postBill, updateDraftBill, type BillInput } from "../../src/modules/purchases/bills.ts";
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
  const { id: localId } = await createSupplier(db, { companyId: c.companyId, name: "Dhaka Cable Industries", bin: "001234567-0101" }, c.accountant);
  const { id: foreignId } = await createSupplier(
    db,
    { companyId: c.companyId, name: "Jinko Solar Co., Ltd.", isForeign: true, currency: "USD" },
    c.accountant,
  );
  const { id: projectId } = await createProject(
    db,
    { companyId: c.companyId, code: "PRJ-1", name: "100 kW rooftop", type: "ROOFTOP", status: "RUNNING", contractValue: "8000000" },
    c.accountant,
  );
  const vat = await db.taxRate.findFirstOrThrow({ where: { companyId: c.companyId, code: "VAT-STD" } });
  const localBill = (overrides: Partial<BillInput> = {}): BillInput => ({
    companyId: c.companyId,
    supplierId: localId,
    supplierInvoiceNo: "M63-0042",
    projectId,
    date: "2026-12-10",
    lines: [
      { description: "DC cable 6 mm²", quantity: "500", unitPrice: "145.50", vatRateId: vat.id, accountId: c.account("5100") },
      { description: "Cable laying", quantity: "1", unitPrice: "12000", accountId: c.account("5300") },
    ],
    ...overrides,
  });
  return { ...c, localId, foreignId, projectId, vat, localBill };
}

async function voucherLines(voucherId: string) {
  const lines = await db.voucherLine.findMany({
    where: { voucherId },
    orderBy: { lineNo: "asc" },
    include: { account: { select: { code: true } } },
  });
  return lines.map((line) => [line.account.code, line.debit.toString(), line.credit.toString(), line.projectId !== null]);
}

describe("purchase bills", () => {
  test("a bill with the supplier's Mushak 6.3 claims input VAT and records what we owe", async () => {
    const c = await setup();
    const { id } = await createDraftBill(db, c.localBill(), c.assistant);
    await rejectsWith(postBill(db, id, c.companyId, c.assistant), "NOT_ALLOWED");
    const posted = await postBill(db, id, c.companyId, c.accountant);
    assert.deepEqual([posted.number, posted.voucherNumber, posted.inputVatClaimed], ["BILL-2627-00001", "PU-2627-00001", true]);

    const bill = await getBill(db, c.companyId, id);
    assert.deepEqual([bill?.subtotal.toString(), bill?.vatTotal.toString(), bill?.total.toString()], ["84750", "10912.5", "95662.5"]);
    assert.deepEqual(await voucherLines(bill!.voucher!.id), [
      ["5100", "72750", "0", true],
      ["5300", "12000", "0", true],
      ["1410", "10912.5", "0", false],
      ["2100", "0", "95662.5", true],
    ]);
    const payable = await db.ledgerEntry.findFirstOrThrow({ where: { voucherId: bill!.voucher!.id, credit: { gt: 0 } } });
    assert.equal(payable.partyId, c.localId);

    // The same supplier invoice cannot be entered twice, and a posted bill cannot be reversed or cancelled.
    await rejectsWith(createDraftBill(db, c.localBill(), c.accountant), "INVALID_INPUT", /already entered as BILL-2627-00001/);
    await rejectsWith(cancelBill(db, id, c.companyId, c.accountant), "INVALID_STATUS", /debit note/);
    await rejectsWith(
      reverseVoucher(db, bill!.voucher!.id, c.companyId, c.accountant, { date: "2026-12-11", reason: "Mistake" }),
      "INVALID_INPUT",
      /debit note/,
    );
  });

  test("without the supplier's Mushak 6.3 number the VAT is part of the cost", async () => {
    const c = await setup();
    const { id } = await createDraftBill(db, c.localBill({ supplierInvoiceNo: "", projectId: null, lines: [c.localBill().lines[0]] }), c.accountant);
    const posted = await postBill(db, id, c.companyId, c.accountant);
    assert.equal(posted.inputVatClaimed, false);
    const bill = await getBill(db, c.companyId, id);
    assert.deepEqual(await voucherLines(bill!.voucher!.id), [
      ["5100", "83662.5", "0", false],
      ["2100", "0", "83662.5", false],
    ]);
  });

  test("a foreign bill is converted at its rate and the payable keeps the foreign amount", async () => {
    const c = await setup();
    const panels = { description: "LONGi 580 W panels", quantity: "620", unitPrice: "68.25", accountId: c.account("5100") };
    const base: BillInput = { companyId: c.companyId, supplierId: c.foreignId, supplierInvoiceNo: "PI-2026-118", projectId: c.projectId, date: "2026-12-10", lines: [panels] };
    await rejectsWith(createDraftBill(db, base, c.accountant), "INVALID_INPUT", /exchange rate: Taka per USD/);
    await rejectsWith(
      createDraftBill(db, { ...base, fxRate: "122.4175", lines: [{ ...panels, vatRateId: c.vat.id }] }, c.accountant),
      "INVALID_INPUT",
      /foreign bill has no VAT/,
    );

    const { id } = await createDraftBill(db, { ...base, fxRate: "122.4175" }, c.accountant);
    await postBill(db, id, c.companyId, c.accountant);
    const bill = await getBill(db, c.companyId, id);
    assert.deepEqual([bill?.currency, bill?.fxRate.toString(), bill?.foreignTotal?.toString(), bill?.total.toString()], ["USD", "122.4175", "42315", "5180096.51"]);
    const payable = await db.voucherLine.findFirstOrThrow({ where: { voucherId: bill!.voucher!.id, credit: { gt: 0 } } });
    assert.deepEqual([payable.currency, payable.fxRate.toString(), payable.foreignAmount?.toString()], ["USD", "122.4175", "42315"]);
    const entry = await db.ledgerEntry.findFirstOrThrow({ where: { voucherLineId: payable.id } });
    assert.deepEqual([entry.currency, entry.foreignAmount?.toString()], ["USD", "42315"]);
  });

  test("drafts can be edited and cancelled; closed projects and cash accounts are refused", async () => {
    const c = await setup();
    const { id } = await createDraftBill(db, c.localBill(), c.assistant);
    await updateDraftBill(db, id, c.localBill({ supplierInvoiceNo: "M63-0043", lines: [c.localBill().lines[1]] }), c.assistant);
    assert.equal((await getBill(db, c.companyId, id))?.total.toString(), "12000");
    await cancelBill(db, id, c.companyId, c.assistant);
    await rejectsWith(postBill(db, id, c.companyId, c.accountant), "INVALID_STATUS");

    await rejectsWith(
      createDraftBill(db, c.localBill({ lines: [{ description: "Oops", quantity: "1", unitPrice: "10", accountId: c.account("1130") }] }), c.accountant),
      "INVALID_ACCOUNT",
    );
    await updateProject(
      db,
      c.projectId,
      { companyId: c.companyId, code: "PRJ-1", name: "100 kW rooftop", type: "ROOFTOP", status: "CLOSED", contractValue: "8000000" },
      c.accountant,
    );
    await rejectsWith(createDraftBill(db, c.localBill({ supplierInvoiceNo: "M63-0099" }), c.accountant), "INVALID_INPUT", /closed/);
  });
});
