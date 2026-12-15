import { test } from "node:test";
import assert from "node:assert/strict";
import { isImportTax, perUnit, spreadByValue } from "./landed-cost.ts";

test("costs are spread by value and add up exactly", () => {
  assert.deepEqual(spreadByValue("100000", ["5180096.51", "1224175", "0"]), ["80885.02", "19114.98", "0.00"]);
  assert.deepEqual(spreadByValue("0.03", ["1", "1", "1"]), ["0.01", "0.01", "0.01"]);
  assert.deepEqual(spreadByValue("0.02", ["1", "1", "1"]), ["0.01", "0.01", "0.00"]);
  assert.deepEqual(spreadByValue("500", ["0", "0"]), ["0.00", "0.00"]);
});

test("landed cost per unit", () => {
  assert.equal(perUnit("5180096.51", "80884.97", "620"), "8485.45");
  assert.equal(perUnit("1000", "0", "0"), "0.00");
  assert.equal(perUnit("100", "0", "2.5"), "40.00");
});

test("import VAT, AT and AIT are claimable taxes, not cost", () => {
  assert.equal(isImportTax("IMPORT_VAT"), true);
  assert.equal(isImportTax("ADVANCE_INCOME_TAX"), true);
  assert.equal(isImportTax("CUSTOMS_DUTY"), false);
  assert.equal(isImportTax(null), false);
});
