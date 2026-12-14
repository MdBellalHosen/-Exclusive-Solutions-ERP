import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { creditLine, splitCredit, type CreditableLine } from "./credit-note-math.ts";

// 40 panels at ৳18,500 less ৳20,000 discount = ৳7,20,000, VAT 15% = ৳1,08,000.
const panels: CreditableLine = {
  quantity: "40",
  net: "720000",
  vat: "108000",
  vatRate: "15",
  creditedQuantity: "0",
  creditedNet: "0",
  creditedVat: "0",
};

describe("credit note lines", () => {
  test("a return is valued at the line's net price per unit", () => {
    assert.deepEqual(creditLine(panels, { quantity: "3" }), {
      quantity: "3.000",
      amount: "54000.00",
      vat: "8100.00",
      total: "62100.00",
    });
  });

  test("a price reduction credits a value with VAT at the line's rate", () => {
    assert.deepEqual(creditLine(panels, { amount: "10000.33" }), {
      quantity: null,
      amount: "10000.33",
      vat: "1500.05",
      total: "11500.38",
    });
    assert.equal(creditLine({ ...panels, vatRate: null }, { amount: "500" }).vat, "0.00");
  });

  test("crediting what is left takes exactly the VAT left", () => {
    const line: CreditableLine = { ...panels, net: "100.00", vat: "15.00", creditedNet: "33.33", creditedVat: "5.01" };
    assert.deepEqual(creditLine(line, { amount: "66.67" }), { quantity: null, amount: "66.67", vat: "9.99", total: "76.66" });
    assert.deepEqual(creditLine({ ...panels, creditedQuantity: "38", creditedNet: "684000", creditedVat: "102600" }, { quantity: "2" }), {
      quantity: "2.000",
      amount: "36000.00",
      vat: "5400.00",
      total: "41400.00",
    });
  });

  test("a line cannot be credited beyond what is left", () => {
    assert.throws(() => creditLine(panels, { quantity: "41" }), /Only 40.000 can still be returned/);
    assert.throws(() => creditLine(panels, { amount: "720000.01" }), /Only 720000.00 of this line/);
    assert.throws(() => creditLine({ ...panels, creditedNet: "720000" }, { amount: "1" }), /credited in full/);
    assert.throws(() => creditLine(panels, {}), /quantity returned or the value/);
    assert.throws(() => creditLine(panels, { amount: "0" }), /more than zero/);
  });
});

describe("splitting a credit", () => {
  test("first what is owed, then retention, then a credit for the customer", () => {
    assert.deepEqual(splitCredit("1000", "1500", "200"), { receivable: "1000.00", retention: "0.00", customerCredit: "0.00" });
    assert.deepEqual(splitCredit("1000", "700", "200"), { receivable: "700.00", retention: "200.00", customerCredit: "100.00" });
    assert.deepEqual(splitCredit("1000", "0", "0"), { receivable: "0.00", retention: "0.00", customerCredit: "1000.00" });
  });
});
