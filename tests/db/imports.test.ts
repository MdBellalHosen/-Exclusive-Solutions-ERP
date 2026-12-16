import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { createCustomer } from "../../src/modules/parties/customers.ts";
import { createProject } from "../../src/modules/projects/projects.ts";
import { importCsv } from "../../src/modules/setup/imports.ts";
import { openingStatus } from "../../src/modules/setup/opening-documents.ts";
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

const CUSTOMERS = [
  "Name,Type,BIN,Phone,Credit limit,Deducts VAT at source",
  'Meghna Dyeing Ltd,Industrial,000111222-0101,01711-000000,"5,00,000",Yes',
  "Rahim Uddin,Residential,,01811-000000,,",
  "Bad Type Co,Spaceship,,,,",
  "Existing Customer,Commercial,,,,No",
].join("\n");

describe("spreadsheet imports", () => {
  test("customers: check saves nothing, import adds the good rows and skips ones already in", async () => {
    const c = await createTestCompany();
    await createCustomer(db, { companyId: c.companyId, name: "Existing Customer", customerType: "COMMERCIAL" }, c.accountant);

    const check = await importCsv(db, { companyId: c.companyId, kind: "customers", text: CUSTOMERS, mode: "check" }, c.assistant);
    assert.deepEqual(check.counts, { ready: 2, imported: 0, skipped: 1, error: 1 });
    assert.deepEqual(check.results.find((r) => r.outcome === "error"), { line: 4, label: "Bad Type Co", outcome: "error", message: 'Type "Spaceship" should be Residential, Commercial, Industrial or Government.' });
    assert.equal(await db.party.count({ where: { companyId: c.companyId, isCustomer: true } }), 1);

    const done = await importCsv(db, { companyId: c.companyId, kind: "customers", text: CUSTOMERS, mode: "import" }, c.assistant);
    assert.deepEqual(done.counts, { ready: 0, imported: 2, skipped: 1, error: 1 });
    const meghna = await db.party.findFirstOrThrow({ where: { companyId: c.companyId, name: "Meghna Dyeing Ltd" } });
    assert.deepEqual([meghna.customerType, meghna.bin, meghna.creditLimit?.toString(), meghna.withholdsVat], ["INDUSTRIAL", "000111222-0101", "500000", true]);

    // The same file again adds nothing twice.
    const again = await importCsv(db, { companyId: c.companyId, kind: "customers", text: CUSTOMERS, mode: "import" }, c.assistant);
    assert.deepEqual(again.counts, { ready: 0, imported: 0, skipped: 3, error: 1 });
  });

  test("suppliers and employees", async () => {
    const c = await createTestCompany();
    const suppliers = await importCsv(
      db,
      {
        companyId: c.companyId,
        kind: "suppliers",
        text: "Supplier name,Foreign,Currency,VDS rate code\nDhaka Cable Co,No,,VDS-S004\nJinko Solar,Yes,USD,\nNo Currency Ltd,Yes,,\n",
        mode: "import",
      },
      c.accountant,
    );
    assert.deepEqual(suppliers.counts, { ready: 0, imported: 2, skipped: 0, error: 1 });
    assert.match(suppliers.results[2].message, /needs its currency/);
    const jinko = await db.party.findFirstOrThrow({ where: { companyId: c.companyId, name: "Jinko Solar" } });
    assert.deepEqual([jinko.isForeign, jinko.currency], [true, "USD"]);

    const employees = await importCsv(db, { companyId: c.companyId, kind: "employees", text: "Employee,Mobile\nSumon Mia,01911-000000\nSumon Mia,01911-000000\n", mode: "import" }, c.accountant);
    assert.deepEqual(employees.counts, { ready: 0, imported: 1, skipped: 0, error: 1 });
    assert.match(employees.results[1].message, /earlier in the file/);
  });

  test("unpaid invoices and bills come in against existing customers, suppliers and projects", async () => {
    const c = await createTestCompany();
    await importCsv(db, { companyId: c.companyId, kind: "customers", text: CUSTOMERS, mode: "import" }, c.accountant);
    await importCsv(db, { companyId: c.companyId, kind: "suppliers", text: "Name,Foreign,Currency\nDhaka Cable Co,No,\nJinko Solar,Yes,USD\n", mode: "import" }, c.accountant);
    await createProject(db, { companyId: c.companyId, code: "PRJ-1", name: "Rooftop", type: "ROOFTOP", status: "RUNNING", contractValue: "1000000" }, c.accountant);

    const invoices = [
      "Customer,Invoice no,Date,Due date,Still owed,Retention held,Project code",
      'meghna dyeing ltd,INV-0912,20/05/2026,19/06/2026,"2,30,000",50000,prj-1',
      "Rahim Uddin,INV-0950,01-Jun-2026,,15000,,",
      "Nobody Ltd,INV-0999,01/06/2026,,1000,,",
      "Rahim Uddin,INV-0951,31/02/2026,,1000,,PRJ-404",
    ].join("\n");
    const check = await importCsv(db, { companyId: c.companyId, kind: "opening-invoices", text: invoices, goLiveDate: "2026-07-01", mode: "check" }, c.accountant);
    assert.deepEqual(check.counts, { ready: 2, imported: 0, skipped: 0, error: 2 });
    assert.match(check.results[2].message, /No customer named "Nobody Ltd"/);
    assert.match(check.results[3].message, /"31\/02\/2026" is not a date.*No project with code "PRJ-404"/);

    const done = await importCsv(db, { companyId: c.companyId, kind: "opening-invoices", text: invoices, goLiveDate: "2026-07-01", mode: "import" }, c.accountant);
    assert.equal(done.counts.imported, 2);
    const again = await importCsv(db, { companyId: c.companyId, kind: "opening-invoices", text: invoices, goLiveDate: "2026-07-01", mode: "import" }, c.accountant);
    assert.deepEqual([again.counts.imported, again.counts.skipped], [0, 2]);

    const bills = await importCsv(
      db,
      {
        companyId: c.companyId,
        kind: "opening-bills",
        text: "Supplier,Supplier's invoice no,Date,Still owed (BDT),Still owed (foreign currency),Booked rate\nDhaka Cable Co,DCC-77,10/06/2026,115000,,\nJinko Solar,PI-55,01/06/2026,,2000,118.50\n",
        goLiveDate: "2026-07-01",
        mode: "import",
      },
      c.accountant,
    );
    assert.equal(bills.counts.imported, 2);

    const status = await openingStatus(db, c.companyId);
    assert.deepEqual([status.totals.invoices, status.totals.bills], ["295000.00", "352000.00"]);
    const meghna = status.invoices.find((i) => i.number === "OB-INV-0912");
    assert.deepEqual([meghna?.project?.code, meghna?.retentionAmount.toString()], ["PRJ-1", "50000"]);
  });

  test("a file without its key columns, or the wrong role, saves nothing", async () => {
    const c = await createTestCompany();
    await rejectsWith(importCsv(db, { companyId: c.companyId, kind: "opening-invoices", text: "Customer,Amount\nX,5\n", goLiveDate: "2026-07-01", mode: "check" }, c.accountant), "INVALID_INPUT", /no Invoice no, Date column/);
    await rejectsWith(importCsv(db, { companyId: c.companyId, kind: "customers", text: "Name\n", mode: "check" }, c.accountant), "INVALID_INPUT", /no rows/);
    await rejectsWith(importCsv(db, { companyId: c.companyId, kind: "opening-bills", text: "x", goLiveDate: "2026-07-01", mode: "check" }, c.assistant), "NOT_ALLOWED");
    await rejectsWith(importCsv(db, { companyId: c.companyId, kind: "customers", text: CUSTOMERS, mode: "check" }, c.auditor), "NOT_ALLOWED");
  });
});
