import { test } from "node:test";
import assert from "node:assert/strict";
import { LedgerError } from "../ledger/errors.ts";
import { cleanSupplier } from "./suppliers.ts";

const base = { companyId: "c1", name: "  Dhaka Cable Industries  " };

test("a local supplier is paid in BDT and keeps its BIN and VDS code", () => {
  const supplier = cleanSupplier({ ...base, bin: "001234567-0101", vdsRateCode: " vds-s004 ", tdsRateCode: "tds-supply" });
  assert.equal(supplier.name, "Dhaka Cable Industries");
  assert.equal(supplier.currency, "BDT");
  assert.equal(supplier.bin, "001234567-0101");
  assert.equal(supplier.vdsRateCode, "VDS-S004");
  assert.equal(supplier.tdsRateCode, "TDS-SUPPLY");
});

test("a foreign supplier defaults to USD and has no BIN or VDS", () => {
  const supplier = cleanSupplier({ ...base, name: "LONGi Green Energy", isForeign: true, bin: "123", vdsRateCode: "VDS-S004" });
  assert.equal(supplier.currency, "USD");
  assert.equal(supplier.bin, null);
  assert.equal(supplier.vdsRateCode, null);
  assert.equal(cleanSupplier({ ...base, isForeign: true, currency: "cny" }).currency, "CNY");
});

test("bad input is refused with a clear message", () => {
  assert.throws(() => cleanSupplier({ ...base, name: " " }), LedgerError);
  assert.throws(() => cleanSupplier({ ...base, currency: "USD" }), /Local suppliers are paid in BDT/);
  assert.throws(() => cleanSupplier({ ...base, isForeign: true, currency: "U$" }), /3-letter code/);
  assert.throws(() => cleanSupplier({ ...base, bin: "BIN-12" }), /digits, spaces and hyphens/);
});
