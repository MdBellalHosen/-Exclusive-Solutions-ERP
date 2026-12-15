import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { postVoucher, reverseVoucher } from "../../src/modules/ledger/vouchers.ts";
import { createSupplier } from "../../src/modules/parties/suppliers.ts";
import { createProject } from "../../src/modules/projects/projects.ts";
import { createDraftBill, getBill, postBill } from "../../src/modules/purchases/bills.ts";
import { cancelDebitNote, createDraftDebitNote, getDebitNote, postDebitNote } from "../../src/modules/purchases/debit-notes.ts";
import { openBills, supplierBalances } from "../../src/modules/purchases/payables.ts";
import { paySupplier } from "../../src/modules/purchases/payments.ts";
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

/**
 * A posted bill from a local supplier:
 *   40 panels at ৳18,000 = ৳7,20,000 + 15% VAT ৳1,08,000
 *   cable ৳50,000, no VAT
 * Total ৳8,78,000.
 */
async function setup(supplierInvoiceNo: string | null = "M63-9001") {
  const c = await createTestCompany();
  const { id: projectId } = await createProject(
    db,
    { companyId: c.companyId, code: "PRJ-5", name: "300 kW rooftop", type: "ROOFTOP", status: "RUNNING", contractValue: "25000000" },
    c.accountant,
  );
  const { id: supplierId } = await createSupplier(db, { companyId: c.companyId, name: "Solar Traders BD", bin: "004321987-0101" }, c.accountant);
  const vat = await db.taxRate.findFirstOrThrow({ where: { companyId: c.companyId, code: "VAT-STD" } });
  const { id: billId } = await createDraftBill(
    db,
    {
      companyId: c.companyId,
      supplierId,
      supplierInvoiceNo,
      projectId,
      date: "2026-12-01",
      lines: [
        { description: "550 W panels", quantity: "40", unitPrice: "18000", vatRateId: vat.id, accountId: c.account("5100") },
        { description: "DC cable", quantity: "1", unitPrice: "50000", accountId: c.account("5100") },
      ],
    },
    c.accountant,
  );
  await postBill(db, billId, c.companyId, c.accountant);
  const bill = (await getBill(db, c.companyId, billId))!;
  const [panels, cable] = bill.lines.map((line) => line.id);
  const note = (direction: string, lines: { billLineId: string; quantity?: string; amount?: string }[], reason = "Adjustment") =>
    createDraftDebitNote(db, { companyId: c.companyId, billId, date: "2026-12-10", direction, reason, supplierDocNo: "SUP-6.7-11", lines }, c.accountant);
  return { ...c, projectId, supplierId, billId, panels, cable, note };
}

describe("debit notes on bills", () => {
  test("goods returned reduce the cost, the input VAT claimed and what we owe", async () => {
    const c = await setup();
    const { id } = await c.note("DECREASE", [{ billLineId: c.panels, quantity: "3" }], "3 panels returned, cracked glass");
    const draft = await getDebitNote(db, c.companyId, id);
    assert.deepEqual([draft?.subtotal.toString(), draft?.vatTotal.toString(), draft?.total.toString()], ["54000", "8100", "62100"]);

    await rejectsWith(postDebitNote(db, id, c.companyId, c.assistant), "NOT_ALLOWED");
    const posted = await postDebitNote(db, id, c.companyId, c.accountant);
    assert.deepEqual([posted.number, posted.supplierOwesUs], ["DN-2627-00001", "0.00"]);

    const note = await getDebitNote(db, c.companyId, id);
    assert.deepEqual(await voucherLines(note!.voucher!.id), [
      ["2100", "62100", "0"],
      ["5100", "0", "54000"],
      ["1410", "0", "8100"],
    ]);
    const costLine = await db.voucherLine.findFirstOrThrow({ where: { voucherId: note!.voucher!.id, credit: 54000 } });
    assert.equal(costLine.projectId, c.projectId);
    assert.equal((await openBills(db, c.companyId, c.supplierId))[0].bdtLeft, "815900.00");

    await rejectsWith(c.note("DECREASE", [{ billLineId: c.panels, quantity: "38" }]), "INVALID_INPUT", /Only 37.000 can still be returned/);
    await rejectsWith(
      reverseVoucher(db, note!.voucher!.id, c.companyId, c.accountant, { date: "2026-12-11", reason: "Mistake" }),
      "INVALID_INPUT",
      /cannot be reversed/,
    );
  });

  test("a price rise adds to the bill; a cut after payment is owed back by the supplier", async () => {
    const c = await setup();
    const { id: rise } = await c.note("INCREASE", [{ billLineId: c.cable, amount: "5000" }], "Copper price rise");
    await postDebitNote(db, rise, c.companyId, c.accountant);
    const riseNote = await getDebitNote(db, c.companyId, rise);
    assert.deepEqual(await voucherLines(riseNote!.voucher!.id), [
      ["5100", "5000", "0"],
      ["2100", "0", "5000"],
    ]);
    assert.equal((await openBills(db, c.companyId, c.supplierId))[0].bdtLeft, "883000.00");

    const payment = await paySupplier(
      db,
      { companyId: c.companyId, supplierId: c.supplierId, date: "2026-12-12", paidFromAccountId: c.account("1130"), allocations: [{ billId: c.billId, amount: "883000" }] },
      c.accountant,
    );
    await postVoucher(db, payment.voucherId, c.companyId, c.admin);
    assert.equal((await openBills(db, c.companyId, c.supplierId)).length, 0);

    const { id: cut } = await c.note("DECREASE", [{ billLineId: c.panels, amount: "10000" }], "Agreed discount");
    const posted = await postDebitNote(db, cut, c.companyId, c.accountant);
    assert.equal(posted.supplierOwesUs, "11500.00");
    const cutNote = await getDebitNote(db, c.companyId, cut);
    assert.deepEqual(await voucherLines(cutNote!.voucher!.id), [
      ["1310", "11500", "0"],
      ["5100", "0", "10000"],
      ["1410", "0", "1500"],
    ]);
    const balances = await supplierBalances(db, c.companyId, c.supplierId);
    assert.deepEqual([balances.payable, balances.advances], ["0.00", "11500.00"]);
  });

  test("without the supplier's Mushak 6.3 the VAT stays in the cost; drafts are checked", async () => {
    const c = await setup(null);
    const { id } = await c.note("DECREASE", [{ billLineId: c.panels, quantity: "3" }]);
    await postDebitNote(db, id, c.companyId, c.accountant);
    const note = await getDebitNote(db, c.companyId, id);
    assert.deepEqual(await voucherLines(note!.voucher!.id), [
      ["2100", "62100", "0"],
      ["5100", "0", "62100"],
    ]);

    await rejectsWith(c.note("SIDEWAYS", [{ billLineId: c.panels, amount: "1" }]), "INVALID_INPUT", /less or more/);
    await rejectsWith(c.note("INCREASE", [{ billLineId: c.cable, amount: "0" }]), "INVALID_INPUT", /more than zero/);
    await rejectsWith(c.note("DECREASE", [{ billLineId: c.panels, amount: "1" }], " "), "INVALID_INPUT", /Say why/);

    const { id: draft } = await c.note("INCREASE", [{ billLineId: c.cable, amount: "100" }]);
    await cancelDebitNote(db, draft, c.companyId, c.accountant);
    await rejectsWith(postDebitNote(db, draft, c.companyId, c.accountant), "INVALID_STATUS");

    const { id: foreignSupplier } = await createSupplier(db, { companyId: c.companyId, name: "Deye", isForeign: true, currency: "USD" }, c.accountant);
    const { id: foreignBill } = await createDraftBill(
      db,
      { companyId: c.companyId, supplierId: foreignSupplier, date: "2026-12-01", fxRate: "121", lines: [{ description: "Inverter", quantity: "1", unitPrice: "1000", accountId: c.account("5100") }] },
      c.accountant,
    );
    await rejectsWith(
      createDraftDebitNote(db, { companyId: c.companyId, billId: foreignBill, date: "2026-12-10", direction: "DECREASE", reason: "x", lines: [] }, c.accountant),
      "INVALID_STATUS",
      /Only posted bills/,
    );
    await postBill(db, foreignBill, c.companyId, c.accountant);
    await rejectsWith(
      createDraftDebitNote(db, { companyId: c.companyId, billId: foreignBill, date: "2026-12-10", direction: "DECREASE", reason: "x", lines: [] }, c.accountant),
      "INVALID_INPUT",
      /Taka bills/,
    );
  });
});
