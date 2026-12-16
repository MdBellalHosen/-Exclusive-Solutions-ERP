import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { reverseVoucher } from "../../src/modules/ledger/vouchers.ts";
import { createCustomer } from "../../src/modules/parties/customers.ts";
import { createSupplier } from "../../src/modules/parties/suppliers.ts";
import { createDraftBill, postBill } from "../../src/modules/purchases/bills.ts";
import { createDraftDebitNote, postDebitNote } from "../../src/modules/purchases/debit-notes.ts";
import { paySupplier } from "../../src/modules/purchases/payments.ts";
import { createDraftCreditNote, postCreditNote } from "../../src/modules/sales/credit-notes.ts";
import { createDraftInvoice, postInvoice } from "../../src/modules/sales/invoices.ts";
import { recordReceipt } from "../../src/modules/sales/receipts.ts";
import { purchaseBook, salesBook, vatReturn, withholdingRegister } from "../../src/modules/tax/books.ts";
import { taxBookRows } from "../../src/modules/tax/export.ts";
import { createTestCompany, db } from "./helpers.ts";

after(async () => {
  await db.$disconnect();
});

/**
 * December 2026:
 *   Sales: an invoice of ৳1,00,000 standard rated (VAT ৳15,000) and ৳20,000 exempt;
 *          a credit note of ৳10,000 + ৳1,500 VAT; the customer deducts ৳3,000 VDS (with certificate).
 *   Purchases: ৳40,000 + ৳6,000 VAT from a registered supplier, ৳30,000 of it paid with ৳4,000 VDS withheld;
 *          ৳5,000 + ৳750 VAT from a supplier with no BIN (not claimable);
 *          USD 1,000 of panels at ৳120 with customs charging ৳18,000 import VAT, ৳6,000 AT and ৳2,000 duty,
 *          and a C&F agent's ৳3,000 + ৳450 VAT; a supplier credit note cutting ৳200 of VAT.
 */
async function setup() {
  const c = await createTestCompany();
  await db.company.update({ where: { id: c.companyId }, data: { bin: "004567891-0101" } });
  const vat = await db.taxRate.findFirstOrThrow({ where: { companyId: c.companyId, code: "VAT-STD" } });
  const exempt = await db.taxRate.findFirstOrThrow({ where: { companyId: c.companyId, code: "VAT-EXEMPT" } });

  const { id: customerId } = await createCustomer(
    db,
    { companyId: c.companyId, name: "Padma Garments", customerType: "INDUSTRIAL", bin: "000111222-0101" },
    c.accountant,
  );
  const { id: invoiceId } = await createDraftInvoice(
    db,
    {
      companyId: c.companyId,
      customerId,
      date: "2026-12-05",
      lines: [
        { description: "Rooftop solar system", quantity: "1", unitPrice: "100000", vatRateId: vat.id, incomeAccountId: c.account("4100") },
        { description: "Training (exempt)", quantity: "1", unitPrice: "20000", vatRateId: exempt.id, incomeAccountId: c.account("4500") },
      ],
    },
    c.accountant,
  );
  await postInvoice(db, invoiceId, c.companyId, c.accountant); // 1,35,000
  const invoice = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: { lines: { orderBy: { lineNo: "asc" } } } });
  const { id: creditId } = await createDraftCreditNote(
    db,
    { companyId: c.companyId, invoiceId, date: "2026-12-20", reason: "PRICE_REDUCTION", lines: [{ invoiceLineId: invoice.lines[0].id, amount: "10000" }] },
    c.accountant,
  );
  await postCreditNote(db, creditId, c.companyId, c.accountant);
  await recordReceipt(
    db,
    {
      companyId: c.companyId,
      customerId,
      date: "2026-12-22",
      depositAccountId: c.account("1130"),
      amountReceived: "47000",
      allocations: [{ invoiceId, amount: "50000", vds: "3000", certificateNo: "M66-PG-0091" }],
    },
    c.accountant,
  );

  const { id: registered } = await createSupplier(
    db,
    { companyId: c.companyId, name: "Dhaka Cable Co", bin: "002345678-0102", vdsRateCode: "VDS-S004" },
    c.accountant,
  );
  const { id: billId } = await createDraftBill(
    db,
    {
      companyId: c.companyId,
      supplierId: registered,
      supplierInvoiceNo: "M63-4410",
      date: "2026-12-08",
      lines: [{ description: "DC cable", quantity: "1", unitPrice: "40000", vatRateId: vat.id, accountId: c.account("5160") }],
    },
    c.accountant,
  );
  await postBill(db, billId, c.companyId, c.accountant);
  const payment = await paySupplier(
    db,
    { companyId: c.companyId, supplierId: registered, date: "2026-12-12", paidFromAccountId: c.account("1130"), allocations: [{ billId, amount: "30000", vds: "4000" }] },
    c.accountant,
  );
  const { id: debitId } = await createDraftDebitNote(
    db,
    {
      companyId: c.companyId,
      billId,
      date: "2026-12-18",
      direction: "DECREASE",
      reason: "Short length delivered",
      supplierDocNo: "M67-0031",
      lines: [{ billLineId: (await db.billLine.findFirstOrThrow({ where: { billId } })).id, amount: "1333.33" }],
    },
    c.accountant,
  );
  await postDebitNote(db, debitId, c.companyId, c.accountant);

  const { id: unregistered } = await createSupplier(db, { companyId: c.companyId, name: "Local hardware shop" }, c.accountant);
  const { id: shopBill } = await createDraftBill(
    db,
    {
      companyId: c.companyId,
      supplierId: unregistered,
      date: "2026-12-09",
      lines: [{ description: "Cable ties and lugs", quantity: "1", unitPrice: "5000", vatRateId: vat.id, accountId: c.account("5600") }],
    },
    c.accountant,
  );
  await postBill(db, shopBill, c.companyId, c.accountant);

  const { id: jinko } = await createSupplier(db, { companyId: c.companyId, name: "Jinko Solar", isForeign: true, currency: "USD" }, c.accountant);
  const { id: importId } = await createDraftBill(
    db,
    {
      companyId: c.companyId,
      supplierId: jinko,
      supplierInvoiceNo: "PI-77",
      date: "2026-12-02",
      fxRate: "120",
      lines: [{ description: "580 W panels", quantity: "1", unitPrice: "1000", accountId: c.account("5100") }],
    },
    c.accountant,
  );
  await postBill(db, importId, c.companyId, c.accountant);
  const { id: customs } = await createSupplier(db, { companyId: c.companyId, name: "Chattogram Customs House" }, c.accountant);
  const { id: customsBill } = await createDraftBill(
    db,
    {
      companyId: c.companyId,
      supplierId: customs,
      supplierInvoiceNo: "BOE C-501",
      importBillId: importId,
      date: "2026-12-10",
      lines: [
        { costType: "CUSTOMS_DUTY", description: "Customs duty", quantity: "1", unitPrice: "2000", accountId: c.account("5200") },
        { costType: "IMPORT_VAT", description: "Import VAT", quantity: "1", unitPrice: "18000", accountId: c.account("5200") },
        { costType: "ADVANCE_TAX", description: "AT", quantity: "1", unitPrice: "6000", accountId: c.account("5200") },
      ],
    },
    c.accountant,
  );
  await postBill(db, customsBill, c.companyId, c.accountant);
  const { id: agent } = await createSupplier(db, { companyId: c.companyId, name: "Seaport C&F", bin: "003456789-0103" }, c.accountant);
  const { id: agentBill } = await createDraftBill(
    db,
    {
      companyId: c.companyId,
      supplierId: agent,
      supplierInvoiceNo: "M63-CF-12",
      importBillId: importId,
      date: "2026-12-11",
      lines: [{ costType: "CF_AGENT", description: "Clearing commission", quantity: "1", unitPrice: "3000", vatRateId: vat.id, accountId: c.account("5200") }],
    },
    c.accountant,
  );
  await postBill(db, agentBill, c.companyId, c.accountant);

  return { ...c, customerId, invoiceId, billId, paymentId: payment.voucherId, registered };
}

describe("tax books", () => {
  test("the Mushak 9.1 figures for the month", async () => {
    const c = await setup();
    const r = await vatReturn(db, c.companyId, "2026-12");
    const note = (lines: { note: number; value: string | null; vat: string }[], n: number) => {
      const line = lines.find((l) => l.note === n)!;
      return [line.value, line.vat];
    };
    assert.deepEqual(note(r.supplies, 4), ["100000.00", "15000.00"]);
    assert.deepEqual(note(r.supplies, 3), ["20000.00", "0.00"]);
    assert.deepEqual(note(r.supplies, 9), ["120000.00", "15000.00"]);
    assert.deepEqual(note(r.purchases, 14), ["43000.00", "6450.00"]); // cable + C&F commission
    assert.deepEqual(note(r.purchases, 15), ["120000.00", "18000.00"]); // panels at customs value, import VAT
    assert.deepEqual(note(r.purchases, 21), ["5000.00", "750.00"]); // no BIN: no credit
    assert.deepEqual(note(r.purchases, 12), ["0.00", "0.00"]); // customs duty is not a purchase
    assert.equal(r.purchases.find((l) => l.note === 23)?.vat, "24450.00");
    const adj = (n: number) => [...r.increasing, ...r.decreasing].find((l) => l.note === n)?.vat;
    assert.deepEqual([adj(24), adj(27), adj(28)], ["4000.00", "200.00", "4200.00"]); // VDS withheld; the supplier's credit note
    assert.deepEqual([adj(29), adj(30), adj(31), adj(33)], ["3000.00", "6000.00", "1500.00", "10500.00"]);
    assert.equal(r.netPayable, "-15750.00"); // 15,000 − 24,450 + 4,200 − 10,500
    assert.deepEqual(r.counts, { invoices: 1, creditNotes: 1, bills: 5, debitNotes: 1 });
    assert.deepEqual(r.waitingForCertificate, []);

    // Nothing from November leaks in.
    const november = await vatReturn(db, c.companyId, "2026-11");
    assert.equal(november.netPayable, "0.00");
  });

  test("the sales book lists invoices and credit notes with VDS suffered", async () => {
    const c = await setup();
    const { rows, totals } = await salesBook(db, c.companyId, "2026-12-01", "2026-12-31");
    assert.deepEqual(
      rows.map((r) => [r.kind, r.customer, r.bin, r.value, r.vat, r.total, r.vdsDeducted, r.certificates.join()]),
      [
        ["INVOICE", "Padma Garments", "000111222-0101", "120000.00", "15000.00", "135000.00", "3000.00", "M66-PG-0091"],
        ["CREDIT_NOTE", "Padma Garments", "000111222-0101", "-10000.00", "-1500.00", "-11500.00", "0.00", ""],
      ],
    );
    assert.deepEqual([totals.value, totals.vat, totals.total], ["110000.00", "13500.00", "123500.00"]);
    assert.equal(rows[0].description, "Rooftop solar system and 1 more");
  });

  test("the purchase book shows claimable VAT, AT and the Mushak 6.6 issued", async () => {
    const c = await setup();
    const { rows, totals } = await purchaseBook(db, c.companyId, "2026-12-01", "2026-12-31");
    assert.deepEqual(
      rows.map((r) => [r.kind, r.supplier, r.value, r.vat, r.advanceTax, r.claimable, r.vdsWithheld, r.certificates.length]),
      [
        ["BILL", "Jinko Solar", "120000.00", "0.00", "0.00", false, "0.00", 0],
        ["BILL", "Dhaka Cable Co", "40000.00", "6000.00", "0.00", true, "4000.00", 1],
        ["BILL", "Local hardware shop", "5000.00", "750.00", "0.00", false, "0.00", 0],
        ["BILL", "Chattogram Customs House", "2000.00", "18000.00", "6000.00", true, "0.00", 0],
        ["BILL", "Seaport C&F", "3000.00", "450.00", "0.00", true, "0.00", 0],
        ["DEBIT_NOTE", "Dhaka Cable Co", "-1333.33", "-200.00", "0.00", true, "0.00", 0],
      ],
    );
    assert.deepEqual([totals.vat, totals.claimableVat, totals.advanceTax, totals.vdsWithheld], ["25000.00", "24250.00", "6000.00", "4000.00"]);
  });

  test("VDS and income tax registers, with what is left to deposit and claim", async () => {
    const c = await setup();
    const vds = await withholdingRegister(db, c.companyId, "VDS", "2026-12-01", "2026-12-31");
    assert.deepEqual(vds.withheld.map((r) => [r.party, r.taxId, r.amount, Boolean(r.certificate)]), [["Dhaka Cable Co", "002345678-0102", "4000.00", true]]);
    assert.deepEqual(vds.deducted.map((r) => [r.party, r.amount, r.certificate]), [["Padma Garments", "3000.00", "M66-PG-0091"]]);
    assert.deepEqual([vds.toDeposit, vds.toClaim], ["4000.00", "3000.00"]);

    // A reversed payment takes its VDS back out.
    await reverseVoucher(db, c.paymentId, c.companyId, c.accountant, { date: "2026-12-28", reason: "Paid twice" });
    const after = await withholdingRegister(db, c.companyId, "VDS", "2026-12-01", "2026-12-31");
    assert.deepEqual([after.totals.withheld, after.toDeposit], ["0.00", "0.00"]);
    const r = await vatReturn(db, c.companyId, "2026-12");
    assert.equal(r.increasing.find((l) => l.note === 24)?.vat, "0.00");

    const tax = await withholdingRegister(db, c.companyId, "INCOME_TAX", "2026-12-01", "2026-12-31");
    assert.deepEqual([tax.withheld.length, tax.deducted.length, tax.toDeposit, tax.toClaim], [0, 0, "0.00", "0.00"]);
  });

  test("the books export as spreadsheet rows", async () => {
    const c = await setup();
    const period = { month: "2026-12", from: "2026-12-01", to: "2026-12-31" };
    const sales = await taxBookRows(db, c.companyId, "sales", period);
    assert.equal(sales.name, "mushak-6.2-sales-book-2026-12-01-to-2026-12-31");
    assert.deepEqual(sales.rows.at(-1)?.slice(7, 11), ["110000.00", "13500.00", "123500.00", "3000.00"]);
    const ret = await taxBookRows(db, c.companyId, "return", period);
    assert.deepEqual(ret.rows.at(-1), [34, "Net payable VAT for the tax period (9c - 23b + 28 - 33)", null, null, "-15750.00"]);
  });
});
