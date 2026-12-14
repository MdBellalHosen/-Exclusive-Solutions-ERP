import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_FORM_LINES, parseInvoicePayload } from "./invoice-form.ts";

const line = {
  description: " Deye 5 kW hybrid inverter ",
  unit: "pcs",
  quantity: "1",
  unitPrice: "118000",
  discount: "",
  vatRateId: "vat",
  incomeAccountId: "sales",
};

test("the invoice form is read and blank rows are dropped", () => {
  const result = parseInvoicePayload(
    JSON.stringify({
      customerId: "c1",
      projectId: "",
      date: "2026-12-14",
      dueDate: "",
      retentionPercent: "",
      notes: "",
      lines: [line, { description: "", unit: "", quantity: "", unitPrice: "", discount: "", vatRateId: "", incomeAccountId: "sales" }],
    }),
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.lines.length, 1);
  assert.equal(result.value.lines[0].description, "Deye 5 kW hybrid inverter");
});

test("broken forms are refused", () => {
  assert.equal(parseInvoicePayload(undefined).ok, false);
  assert.equal(parseInvoicePayload("[").ok, false);
  assert.deepEqual(parseInvoicePayload(JSON.stringify({ lines: null })), { ok: false, error: "Add at least one line." });
  const many = Array.from({ length: MAX_FORM_LINES + 1 }, () => line);
  assert.equal(parseInvoicePayload(JSON.stringify({ lines: many })).ok, false);
});
