import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_VOUCHER_LINES, parseVoucherPayload } from "./voucher-form.ts";

const valid = {
  type: "PAYMENT",
  date: "2026-12-14",
  narration: " Office rent ",
  reference: "",
  lines: [
    { accountId: "rent", debit: "45,000", credit: "", partyId: "", projectId: "", narration: "" },
    { accountId: "bank", debit: "", credit: "45000", partyId: "", projectId: "p1", narration: "Dec" },
    { accountId: "", debit: "", credit: "", partyId: "", projectId: "", narration: "" },
  ],
};

test("a valid form is read, trimmed, and blank rows are dropped", () => {
  const result = parseVoucherPayload(JSON.stringify(valid));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.type, "PAYMENT");
  assert.equal(result.value.narration, "Office rent");
  assert.deepEqual(result.value.lines, [
    { accountId: "rent", debit: "45,000", credit: "", partyId: null, projectId: null, narration: null },
    { accountId: "bank", debit: "", credit: "45000", partyId: null, projectId: "p1", narration: "Dec" },
  ]);
});

test("broken or tampered forms give a clear message", () => {
  assert.deepEqual(parseVoucherPayload(null), { ok: false, error: "The form was empty. Reload and try again." });
  assert.equal(parseVoucherPayload("{not json").ok, false);
  assert.deepEqual(parseVoucherPayload(JSON.stringify({ ...valid, type: "SALES" })), {
    ok: false,
    error: "Choose the voucher type.",
  });
  assert.deepEqual(parseVoucherPayload(JSON.stringify({ ...valid, date: "14/12/2026" })), {
    ok: false,
    error: "Choose the voucher date.",
  });
  assert.deepEqual(parseVoucherPayload(JSON.stringify({ ...valid, lines: "x" })), {
    ok: false,
    error: "Add at least two lines.",
  });
});

test("too many lines are refused", () => {
  const lines = Array.from({ length: MAX_VOUCHER_LINES + 1 }, () => valid.lines[0]);
  assert.equal(parseVoucherPayload(JSON.stringify({ ...valid, lines })).ok, false);
});
