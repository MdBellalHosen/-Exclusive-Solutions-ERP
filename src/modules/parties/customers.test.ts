import { test } from "node:test";
import assert from "node:assert/strict";
import { LedgerError } from "../ledger/errors.ts";
import { cleanCustomer } from "./customers.ts";

const base = { companyId: "c", name: "  Bogura Cold Storage Ltd. ", customerType: "INDUSTRIAL" };

test("the customer form is tidied: trimmed text, empty fields as null, lower-case email", () => {
  const clean = cleanCustomer({
    ...base,
    email: " Accounts@BoguraCold.COM ",
    phone: "",
    bin: "000123456-0101",
    creditLimit: "5,00,000",
    withholdsVat: true,
  });
  assert.equal(clean.name, "Bogura Cold Storage Ltd.");
  assert.equal(clean.email, "accounts@boguracold.com");
  assert.equal(clean.phone, null);
  assert.equal(clean.bin, "000123456-0101");
  assert.equal(clean.creditLimit, "500000.00");
  assert.equal(clean.withholdsVat, true);
  assert.equal(clean.withholdsIncomeTax, false);
});

test("bad input is refused with a message for the person filling the form", () => {
  const message = (input: Parameters<typeof cleanCustomer>[0]) => {
    try {
      cleanCustomer(input);
      return "no error";
    } catch (error) {
      assert.ok(error instanceof LedgerError);
      return error.message;
    }
  };
  assert.equal(message({ ...base, name: " " }), "Enter the customer's name.");
  assert.equal(message({ ...base, customerType: "VIP" }), "Choose the type of customer.");
  assert.equal(message({ ...base, email: "nope" }), "Enter a valid email address, or leave it empty.");
  assert.equal(message({ ...base, bin: "BIN-123" }), "BIN can only contain digits, spaces and hyphens.");
  assert.equal(message({ ...base, creditLimit: "-5" }), "The credit limit cannot be negative.");
  assert.equal(message({ ...base, creditLimit: "lots" }), "Enter the credit limit as an amount, e.g. 500000.");
});
