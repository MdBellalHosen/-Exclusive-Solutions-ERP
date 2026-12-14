import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { foreignSettlement, suggestWithholding } from "./withholding.ts";

describe("withholding on supplier payments", () => {
  test("VDS is the VAT inside the amount; TDS is on the value before VAT", () => {
    // ৳1,10,000 to a construction firm: VAT inside at 10% is ৳10,000; TDS 5% on ৳1,00,000.
    assert.deepEqual(suggestWithholding("110000", "10", "5"), { vds: "10000.00", tds: "5000.00", net: "95000.00" });
    // 15% VAT inside ৳1,15,000.
    assert.deepEqual(suggestWithholding("115000", "15", null), { vds: "15000.00", tds: "0.00", net: "100000.00" });
    assert.deepEqual(suggestWithholding("50000", null, "3"), { vds: "0.00", tds: "1500.00", net: "48500.00" });
    assert.deepEqual(suggestWithholding("1000.01", "7.5", "2.25"), { vds: "69.77", tds: "20.93", net: "909.31" });
  });
});

describe("foreign bill settlement", () => {
  test("a weaker Taka on the payment date is an exchange loss", () => {
    assert.deepEqual(
      foreignSettlement({ foreignAmount: "10000", foreignLeft: "42315", bdtLeft: "5180096.51", billRate: "122.4175", paymentRate: "123" }),
      { cleared: "1224175.00", paid: "1230000.00", difference: "5825.00" },
    );
  });

  test("paying off the rest clears exactly the BDT left, and a stronger Taka is a gain", () => {
    assert.deepEqual(
      foreignSettlement({ foreignAmount: "32315", foreignLeft: "32315", bdtLeft: "3955921.51", billRate: "122.4175", paymentRate: "121.5" }),
      { cleared: "3955921.51", paid: "3926272.50", difference: "-29649.01" },
    );
  });
});
