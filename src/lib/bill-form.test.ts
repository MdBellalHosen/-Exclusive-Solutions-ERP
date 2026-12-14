import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBillPayload } from "./bill-form.ts";

test("the bill form drops blank rows and trims values", () => {
  const result = parseBillPayload(
    JSON.stringify({
      supplierId: "s1",
      supplierInvoiceNo: " 6.3-0042 ",
      date: "2026-12-10",
      lines: [
        { description: " DC cable 6 mm² ", quantity: "500", unitPrice: "145.50", vatRateId: "v", accountId: "a", projectId: "" },
        { description: "", quantity: "1", unitPrice: "", vatRateId: "", accountId: "a", projectId: "" },
      ],
    }),
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.supplierInvoiceNo, "6.3-0042");
  assert.equal(result.value.lines.length, 1);
  assert.equal(result.value.lines[0].description, "DC cable 6 mm²");
  assert.equal(result.value.fxRate, "");
});

test("an unreadable or oversized form is refused", () => {
  assert.equal(parseBillPayload("").ok, false);
  assert.equal(parseBillPayload("[").ok, false);
  assert.equal(parseBillPayload(JSON.stringify({ lines: Array.from({ length: 101 }, () => ({})) })).ok, false);
});
