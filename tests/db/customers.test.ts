import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import {
  createCustomer,
  listCustomers,
  setCustomerActive,
  updateCustomer,
} from "../../src/modules/parties/customers.ts";
import { updateCompanyDetails } from "../../src/modules/setup/company.ts";
import { createTestCompany, db } from "./helpers.ts";

after(async () => {
  await db.$disconnect();
});

async function rejectsWith(promise: Promise<unknown>, code: LedgerErrorCode, message?: RegExp) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof LedgerError, `expected a LedgerError, got ${String(error)}`);
    assert.equal(error.code, code, error.message);
    if (message) assert.match(error.message, message);
    return true;
  });
}

describe("customers", () => {
  test("a customer is added, found by search, edited and deactivated", async () => {
    const c = await createTestCompany();
    const { id } = await createCustomer(
      db,
      {
        companyId: c.companyId,
        name: "Mongla Port Authority",
        customerType: "GOVERNMENT",
        code: "C-001",
        bin: "000111222-0101",
        withholdsVat: true,
        withholdsIncomeTax: true,
      },
      c.assistant,
    );

    const found = await listCustomers(db, c.companyId, { search: "mongla" });
    assert.deepEqual(found.map((p) => p.id), [id]);
    assert.equal(found[0].isCustomer, true);
    assert.equal(found[0].withholdsVat, true);

    await updateCustomer(
      db,
      id,
      { companyId: c.companyId, name: "Mongla Port Authority (MPA)", customerType: "GOVERNMENT", code: "C-001" },
      c.accountant,
    );
    const updated = await db.party.findUniqueOrThrow({ where: { id } });
    assert.equal(updated.name, "Mongla Port Authority (MPA)");
    assert.equal(updated.withholdsVat, false);

    await setCustomerActive(db, id, c.companyId, false, c.accountant);
    assert.equal((await db.party.findUniqueOrThrow({ where: { id } })).active, false);
  });

  test("duplicate codes and roles without drafting rights are refused", async () => {
    const c = await createTestCompany();
    await createCustomer(db, { companyId: c.companyId, name: "A", customerType: "RESIDENTIAL", code: "C-9" }, c.accountant);
    await rejectsWith(
      createCustomer(db, { companyId: c.companyId, name: "B", customerType: "RESIDENTIAL", code: "C-9" }, c.accountant),
      "INVALID_INPUT",
      /already used by A/,
    );
    await rejectsWith(
      createCustomer(db, { companyId: c.companyId, name: "C", customerType: "RESIDENTIAL" }, c.auditor),
      "NOT_ALLOWED",
    );
  });

  test("a customer from another company is not found", async () => {
    const c = await createTestCompany();
    const other = await createTestCompany();
    const { id } = await createCustomer(db, { companyId: other.companyId, name: "X", customerType: "COMMERCIAL" }, other.accountant);
    await rejectsWith(
      updateCustomer(db, id, { companyId: c.companyId, name: "Y", customerType: "COMMERCIAL" }, c.accountant),
      "NOT_FOUND",
    );
  });
});

describe("company details", () => {
  test("an Admin sets the BIN shown on tax invoices; others cannot", async () => {
    const c = await createTestCompany();
    await updateCompanyDetails(
      db,
      c.companyId,
      { name: "Exclusive Solutions Ltd.", bin: "004567891-0101", address: "Baridhara DOHS, Dhaka" },
      c.admin,
    );
    const company = await db.company.findUniqueOrThrow({ where: { id: c.companyId } });
    assert.equal(company.bin, "004567891-0101");
    await rejectsWith(updateCompanyDetails(db, c.companyId, { name: "X" }, c.accountant), "NOT_ALLOWED");
    await rejectsWith(updateCompanyDetails(db, c.companyId, { name: "X", bin: "ABC" }, c.admin), "INVALID_INPUT");
  });
});
