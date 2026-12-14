import { test } from "node:test";
import assert from "node:assert/strict";
import { parseReceiptPayload } from "./receipt-form.ts";

test("the receipt form keeps only the invoices it settles", () => {
  const result = parseReceiptPayload(
    JSON.stringify({
      customerId: "c1",
      date: "2026-12-12",
      depositAccountId: "bank",
      amountReceived: " 1,01,200 ",
      reference: "Cheque 778812",
      narration: "",
      allocations: [
        { invoiceId: "i1", amount: "115000", vds: "11500", ait: "2300", certificateNo: " M66-1 " },
        { invoiceId: "i2", amount: "", retention: "", vds: "", ait: "", certificateNo: "" },
        { invoiceId: "i3", amount: "", retention: "6000", vds: "", ait: "", certificateNo: "" },
      ],
    }),
  );
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.value.amountReceived, "1,01,200");
  assert.deepEqual(result.value.allocations, [
    { invoiceId: "i1", amount: "115000", retention: "", vds: "11500", ait: "2300", certificateNo: "M66-1" },
    { invoiceId: "i3", amount: "", retention: "6000", vds: "", ait: "", certificateNo: "" },
  ]);
});

test("an unreadable form is refused", () => {
  assert.equal(parseReceiptPayload("").ok, false);
  assert.equal(parseReceiptPayload("{").ok, false);
});
