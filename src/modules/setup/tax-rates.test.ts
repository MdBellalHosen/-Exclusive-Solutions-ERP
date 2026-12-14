import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanRate } from "./tax-rates.ts";

test("rates are kept as percents with four decimals", () => {
  assert.equal(cleanRate("15"), "15.0000");
  assert.equal(cleanRate("7.5"), "7.5000");
  assert.equal(cleanRate("0"), "0.0000");
  assert.equal(cleanRate("2.25"), "2.2500");
  assert.throws(() => cleanRate("101"), /more than 100%/);
  assert.throws(() => cleanRate("abc"), /as a percent/);
});
