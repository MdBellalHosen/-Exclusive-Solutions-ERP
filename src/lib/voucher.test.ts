import { test } from "node:test";
import assert from "node:assert/strict";
import { checkVoucherLines, formatVoucherNumber } from "./voucher.ts";

test("voucher numbers carry type, fiscal year and a 5-digit sequence", () => {
  assert.equal(formatVoucherNumber("PAYMENT", "2627", 1), "PV-2627-00001");
  assert.equal(formatVoucherNumber("RECEIPT", "2627", 42), "RV-2627-00042");
  assert.equal(formatVoucherNumber("CONTRA", "2526", 123456), "CV-2526-123456");
  assert.throws(() => formatVoucherNumber("JOURNAL", "2627", 0), RangeError);
  assert.throws(() => formatVoucherNumber("JOURNAL", "2627", 1.5), RangeError);
});

test("a balanced voucher passes", () => {
  const result = checkVoucherLines([
    { accountId: "bank", debit: "186000" },
    { accountId: "customer-advance", credit: "186000.00" },
  ]);
  assert.deepEqual(result, {
    ok: true,
    errors: [],
    totalDebit: "186000.00",
    totalCredit: "186000.00",
  });
});

test("a customer receipt net of VDS and AIT balances", () => {
  const result = checkVoucherLines([
    { accountId: "bank", debit: "850000" },
    { accountId: "vds-claimable", debit: "100000" },
    { accountId: "ait-claimable", debit: "50000" },
    { accountId: "customer-receivable", credit: "1000000" },
  ]);
  assert.equal(result.ok, true);
  assert.equal(result.totalDebit, "1000000.00");
});

test("an unbalanced voucher is refused with both totals", () => {
  const result = checkVoucherLines([
    { accountId: "rent", debit: "45000" },
    { accountId: "bank", credit: "40000" },
  ]);
  assert.equal(result.ok, false);
  assert.deepEqual(result.errors, ["Total debit 45000.00 does not equal total credit 40000.00."]);
});

test("each line needs an account and exactly one side", () => {
  const result = checkVoucherLines([
    { accountId: "", debit: "100" },
    { accountId: "bank", debit: "50", credit: "50" },
    { accountId: "cash" },
    { accountId: "sales", credit: "50" },
  ]);
  assert.equal(result.ok, false);
  assert.deepEqual(result.errors, [
    "Line 1: choose an account.",
    "Line 2: enter a debit or a credit, not both.",
    "Line 3: enter a debit or a credit amount.",
    "Total debit 150.00 does not equal total credit 100.00.",
  ]);
});

test("negative, invalid and single-line vouchers are refused", () => {
  assert.deepEqual(checkVoucherLines([{ accountId: "cash", debit: "10" }]).errors.at(0),
    "A voucher needs at least two lines.");

  const negative = checkVoucherLines([
    { accountId: "cash", debit: "-10" },
    { accountId: "bank", credit: "-10" },
  ]);
  assert.ok(negative.errors.includes("Line 1: amounts cannot be negative."));

  const invalid = checkVoucherLines([
    { accountId: "cash", debit: "ten" },
    { accountId: "bank", credit: "10" },
  ]);
  assert.ok(invalid.errors.includes("Line 1: the amount is not a valid number."));
});
