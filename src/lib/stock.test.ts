import { test } from "node:test";
import assert from "node:assert/strict";
import { fromQuantity, parseStored, stockLevel, stockValue, toQuantity } from "./stock.ts";

test("quantities keep three decimals exactly", () => {
  assert.equal(toQuantity("1,250.5"), 1250500n);
  assert.equal(fromQuantity(1250500n), "1250.5");
  assert.equal(fromQuantity(-3000n), "-3");
  assert.equal(parseStored("-12.500"), -12500n);
  assert.equal(parseStored(null), 0n);
  assert.throws(() => toQuantity("-1"));
  assert.throws(() => toQuantity("ten"));
});

test("value is quantity times price, to the nearest paisa", () => {
  assert.equal(stockValue(2500n, 1740000n), 4350000n);
  assert.equal(stockValue(333n, 100n), 33n);
});

test("stock is low at the reorder level and out at zero", () => {
  assert.equal(stockLevel(0n, 5000n), "out");
  assert.equal(stockLevel(5000n, 5000n), "low");
  assert.equal(stockLevel(6000n, 5000n), "ok");
  assert.equal(stockLevel(1000n, 0n), "ok");
});
