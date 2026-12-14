import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { billAmounts, parseFxRate, toBdt } from "./bill-math.ts";

describe("purchase bill amounts", () => {
  test("a local bill adds VAT per line", () => {
    const bill = billAmounts([
      { quantity: "500", unitPrice: "145.50", vatRate: "15" }, // 72,750 + 10,912.50
      { quantity: "1", unitPrice: "12000" },
    ]);
    assert.deepEqual(
      bill.lines.map((line) => [line.net, line.vat, line.netBdt]),
      [
        ["72750.00", "10912.50", "72750.00"],
        ["12000.00", "0.00", "12000.00"],
      ],
    );
    assert.deepEqual([bill.foreignTotal, bill.subtotal, bill.vatTotal, bill.total], [null, "84750.00", "10912.50", "95662.50"]);
  });

  test("a foreign bill converts each line to BDT at the bill's rate", () => {
    const bill = billAmounts(
      [
        { quantity: "620", unitPrice: "68.25" }, // USD 42,315.00
        { quantity: "3", unitPrice: "0.33" }, // USD 0.99
      ],
      "USD",
      "122.4175",
    );
    assert.equal(bill.foreignTotal, "42315.99");
    assert.deepEqual(bill.lines.map((line) => line.netBdt), ["5180096.51", "121.19"]);
    assert.deepEqual([bill.subtotal, bill.vatTotal, bill.total], ["5180217.70", "0.00", "5180217.70"]);
  });

  test("foreign bills need a rate and carry no VAT", () => {
    assert.throws(() => billAmounts([{ quantity: "1", unitPrice: "10" }], "USD", ""), /Exchange rate/);
    assert.throws(() => billAmounts([{ quantity: "1", unitPrice: "10", vatRate: "15" }], "USD", "120"), /no VAT/);
    assert.equal(billAmounts([{ quantity: "1", unitPrice: "10", vatRate: "0" }], "USD", "120").total, "1200.00");
  });

  test("conversion rounds half up to the paisa", () => {
    assert.equal(parseFxRate("117.5"), 117500000n);
    assert.equal(toBdt("1000.00", parseFxRate("117.123456")), "117123.46");
    assert.equal(toBdt("0.01", parseFxRate("0.5")), "0.01");
  });
});
