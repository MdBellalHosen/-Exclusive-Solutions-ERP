import { test } from "node:test";
import assert from "node:assert/strict";
import { readTable, readYesNo, templateRows } from "./import-templates.ts";

test("headers match loosely and in any order; blank rows are skipped", () => {
  const csv = '﻿Invoice Number,CUSTOMER NAME,date,Still owed,Notes\r\nINV-1,"Rahman & Sons, Ltd",01/06/2026,"1,20,000",x\r\n,,,,\r\nINV-2,Padma,2026-06-02,500,\r\n';
  const { rows, missing, unknown } = readTable("opening-invoices", csv);
  assert.deepEqual(missing, []);
  assert.deepEqual(unknown, ["Notes"]);
  assert.deepEqual(
    rows.map((r) => [r.line, r.values.number, r.values.customer, r.values.date, r.values.amount, r.values.retention]),
    [
      [2, "INV-1", "Rahman & Sons, Ltd", "01/06/2026", "1,20,000", ""],
      [4, "INV-2", "Padma", "2026-06-02", "500", ""],
    ],
  );
});

test("a missing required column is named", () => {
  assert.deepEqual(readTable("opening-bills", "Supplier,Amount\nX,5\n").missing, ["Supplier's invoice no", "Date"]);
});

test("templates read back into their own columns", () => {
  const rows = templateRows("customers");
  const csv = rows.map((r) => r.map((c) => (c.includes(",") ? `"${c}"` : c)).join(",")).join("\n");
  const { rows: back, missing } = readTable("customers", csv);
  assert.deepEqual(missing, []);
  assert.equal(back[0].values.name, "Meghna Dyeing Ltd");
  assert.equal(back[0].values.withholdsVat, "Yes");
});

test("yes and no in English or Bangla", () => {
  assert.deepEqual(["Yes", "y", "TRUE", "হ্যাঁ", "No", "", "না", "maybe"].map(readYesNo), [true, true, true, true, false, false, false, null]);
});
