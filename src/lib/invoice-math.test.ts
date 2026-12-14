import { test } from "node:test";
import assert from "node:assert/strict";
import { invoiceAmounts, lineAmounts } from "./invoice-math.ts";

test("panels at 15% VAT", () => {
  // 3 × TW Solar 585 W panels at ৳17,400.
  assert.deepEqual(lineAmounts({ quantity: "3", unitPrice: "17400", vatRate: "15" }), {
    gross: "52200.00",
    discount: "0.00",
    net: "52200.00",
    vat: "7830.00",
    total: "60030.00",
  });
});

test("a discount reduces the taxable value before VAT", () => {
  assert.deepEqual(lineAmounts({ quantity: 1, unitPrice: "118000", discount: "8000", vatRate: "15" }), {
    gross: "118000.00",
    discount: "8000.00",
    net: "110000.00",
    vat: "16500.00",
    total: "126500.00",
  });
});

test("fractional quantities and rates round half up to the paisa", () => {
  // 2.5 m of cable at ৳33.33 = 83.325 → 83.33; VAT 7.5% of 83.33 = 6.24975 → 6.25.
  assert.deepEqual(lineAmounts({ quantity: "2.5", unitPrice: "33.33", vatRate: "7.5" }), {
    gross: "83.33",
    discount: "0.00",
    net: "83.33",
    vat: "6.25",
    total: "89.58",
  });
  assert.equal(lineAmounts({ quantity: "1", unitPrice: "100", vatRate: "" }).vat, "0.00");
});

test("bad lines are refused", () => {
  assert.throws(() => lineAmounts({ quantity: "0", unitPrice: "10" }), /more than zero/);
  assert.throws(() => lineAmounts({ quantity: "-1", unitPrice: "10" }), /not a number/);
  assert.throws(() => lineAmounts({ quantity: "1", unitPrice: "10", discount: "11" }), /more than the line value/);
  assert.throws(() => lineAmounts({ quantity: "1", unitPrice: "10", vatRate: "abc" }), /not a number/);
});

test("invoice totals add the rounded lines; retention comes off what is due now", () => {
  const amounts = invoiceAmounts(
    [
      { quantity: "3", unitPrice: "17400", vatRate: "15" },
      { quantity: "1", unitPrice: "118000", discount: "8000", vatRate: "15" },
      { quantity: "1", unitPrice: "25000", vatRate: "0" },
    ],
    "5",
  );
  assert.deepEqual(amounts, {
    subtotal: "195200.00",
    discountTotal: "8000.00",
    vatTotal: "24330.00",
    total: "211530.00",
    retention: "10576.50",
    receivable: "200953.50",
  });
});

test("no retention by default, and never more than 100%", () => {
  assert.equal(invoiceAmounts([{ quantity: 1, unitPrice: "100" }]).retention, "0.00");
  assert.throws(() => invoiceAmounts([{ quantity: 1, unitPrice: "100" }], "120"), /100%/);
});
