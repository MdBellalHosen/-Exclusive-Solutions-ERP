import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { fromDbDate } from "../../src/lib/dates.ts";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { createSupplier, getSupplier, listSuppliers, setSupplierActive, updateSupplier } from "../../src/modules/parties/suppliers.ts";
import { addTaxRate, endTaxRate, rateInEffect } from "../../src/modules/setup/tax-rates.ts";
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

describe("tax rates", () => {
  test("a new rate for a code ends the old one the day before; only Admins change rates", async () => {
    const c = await createTestCompany();
    const base = { companyId: c.companyId, code: "tds-supply", name: "Supply of goods", kind: "TDS" };
    await addTaxRate(db, { ...base, rate: "5", effectiveFrom: "2026-07-01" }, c.admin);
    await addTaxRate(db, { ...base, rate: "4", effectiveFrom: "2026-10-01", description: "Finance Act change" }, c.admin);

    const rows = await db.taxRate.findMany({ where: { companyId: c.companyId, code: "TDS-SUPPLY" }, orderBy: { effectiveFrom: "asc" } });
    assert.deepEqual(
      rows.map((row) => [row.rate.toString(), fromDbDate(row.effectiveFrom), row.effectiveTo ? fromDbDate(row.effectiveTo) : null]),
      [
        ["5", "2026-07-01", "2026-09-30"],
        ["4", "2026-10-01", null],
      ],
    );
    assert.equal((await rateInEffect(db, c.companyId, "TDS-SUPPLY", "2026-09-30"))?.rate.toString(), "5");
    assert.equal((await rateInEffect(db, c.companyId, "TDS-SUPPLY", "2026-10-01"))?.rate.toString(), "4");
    assert.equal(await rateInEffect(db, c.companyId, "TDS-SUPPLY", "2026-06-30"), null);

    await rejectsWith(addTaxRate(db, { ...base, rate: "3", effectiveFrom: "2026-08-01" }, c.admin), "INVALID_INPUT", /must start after/);
    await rejectsWith(addTaxRate(db, { ...base, kind: "VDS", rate: "3", effectiveFrom: "2027-01-01" }, c.admin), "INVALID_INPUT", /already used for TDS/);
    await rejectsWith(addTaxRate(db, { ...base, code: "TDS-X", rate: "3", effectiveFrom: "2027-01-01" }, c.accountant), "NOT_ALLOWED");

    await endTaxRate(db, rows[1].id, c.companyId, "2026-12-31", c.admin);
    assert.equal(await rateInEffect(db, c.companyId, "TDS-SUPPLY", "2027-01-01"), null);
    await rejectsWith(endTaxRate(db, rows[1].id, c.companyId, "2026-09-01", c.admin), "INVALID_INPUT", /before the rate starts/);
  });
});

describe("suppliers", () => {
  test("suppliers carry VDS and TDS codes that must exist in the tax rates", async () => {
    const c = await createTestCompany();
    const local = {
      companyId: c.companyId,
      name: "Bengal Structures Ltd.",
      bin: "002345678-0102",
      vdsRateCode: "VDS-S004",
      tdsRateCode: "TDS-CONTRACT",
    };
    await rejectsWith(createSupplier(db, local, c.assistant), "INVALID_INPUT", /no TDS rate with code TDS-CONTRACT/);
    await addTaxRate(db, { companyId: c.companyId, code: "TDS-CONTRACT", name: "Contractor", kind: "TDS", rate: "5", effectiveFrom: "2026-07-01" }, c.admin);
    const { id } = await createSupplier(db, local, c.assistant);

    const supplier = await getSupplier(db, c.companyId, id);
    assert.deepEqual(
      [supplier?.isSupplier, supplier?.isCustomer, supplier?.currency, supplier?.vdsRateCode, supplier?.tdsRateCode],
      [true, false, "BDT", "VDS-S004", "TDS-CONTRACT"],
    );

    const foreign = await createSupplier(
      db,
      { companyId: c.companyId, name: "Jinko Solar Co., Ltd.", isForeign: true, currency: "USD", vdsRateCode: "VDS-S004" },
      c.accountant,
    );
    const jinko = await getSupplier(db, c.companyId, foreign.id);
    assert.deepEqual([jinko?.currency, jinko?.vdsRateCode], ["USD", null]);

    await rejectsWith(createSupplier(db, { ...local, name: "Other", code: "S1" }, c.auditor), "NOT_ALLOWED");
    await updateSupplier(db, id, { ...local, code: "S1", tdsRateCode: "" }, c.accountant);
    assert.equal((await getSupplier(db, c.companyId, id))?.tdsRateCode, null);
    await rejectsWith(createSupplier(db, { ...local, name: "Other", code: "S1" }, c.accountant), "INVALID_INPUT", /already used/);

    await setSupplierActive(db, id, c.companyId, false, c.accountant);
    assert.deepEqual(
      (await listSuppliers(db, c.companyId)).map((s) => [s.name, s.active]),
      [
        ["Jinko Solar Co., Ltd.", true],
        ["Bengal Structures Ltd.", false],
      ],
    );
  });
});
