import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { perUnit, spreadByValue } from "../../src/lib/landed-cost.ts";
import { fromPaisa, toPaisa } from "../../src/lib/money.ts";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { createSupplier } from "../../src/modules/parties/suppliers.ts";
import { createProject } from "../../src/modules/projects/projects.ts";
import { createDraftBill, getBill, landedCostSummary, postBill, type BillInput } from "../../src/modules/purchases/bills.ts";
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

/**
 * An import from Jinko at ৳122.4175 per USD:
 *   620 panels × USD 68.25 = USD 42,315 = ৳51,80,096.51
 *   2 inverters × USD 2,500 = USD 5,000 = ৳6,12,087.50
 */
async function setup() {
  const c = await createTestCompany();
  const { id: projectId } = await createProject(
    db,
    { companyId: c.companyId, code: "PRJ-9", name: "500 kW rooftop", type: "ROOFTOP", status: "RUNNING", contractValue: "40000000" },
    c.accountant,
  );
  const { id: jinko } = await createSupplier(db, { companyId: c.companyId, name: "Jinko Solar", isForeign: true, currency: "USD" }, c.accountant);
  const { id: customs } = await createSupplier(db, { companyId: c.companyId, name: "Chattogram Customs House" }, c.accountant);
  const { id: agent } = await createSupplier(db, { companyId: c.companyId, name: "Seaport C&F Agency", bin: "003456789-0103" }, c.accountant);

  const { id: importId } = await createDraftBill(
    db,
    {
      companyId: c.companyId,
      supplierId: jinko,
      supplierInvoiceNo: "PI-2026-118",
      projectId,
      date: "2026-12-01",
      fxRate: "122.4175",
      lines: [
        { description: "580 W panels", quantity: "620", unitPrice: "68.25", accountId: c.account("5100") },
        { description: "50 kW inverters", quantity: "2", unitPrice: "2500", accountId: c.account("5100") },
      ],
    },
    c.accountant,
  );
  await postBill(db, importId, c.companyId, c.accountant);
  const vat = await db.taxRate.findFirstOrThrow({ where: { companyId: c.companyId, code: "VAT-STD" } });
  return { ...c, projectId, jinko, customs, agent, importId, vat };
}

describe("import landed cost", () => {
  test("duty and clearing costs go to the project's import costs; import taxes are claimed", async () => {
    const c = await setup();
    const duty = c.account("5200");
    const customsBill: BillInput = {
      companyId: c.companyId,
      supplierId: c.customs,
      supplierInvoiceNo: "BOE C-48812",
      importBillId: c.importId,
      date: "2026-12-08",
      lines: [
        { costType: "CUSTOMS_DUTY", description: "Customs duty 1%", quantity: "1", unitPrice: "57921.84", accountId: duty },
        { costType: "IMPORT_VAT", description: "Import VAT", quantity: "1", unitPrice: "868827.60", accountId: duty },
        { costType: "ADVANCE_TAX", description: "AT", quantity: "1", unitPrice: "289609.20", accountId: duty },
        { costType: "ADVANCE_INCOME_TAX", description: "AIT", quantity: "1", unitPrice: "289609.20", accountId: duty },
      ],
    };
    const { id: customsId } = await createDraftBill(db, customsBill, c.accountant);
    const draft = await getBill(db, c.companyId, customsId);
    assert.deepEqual([draft?.isImport, draft?.importBillId, draft?.projectId], [true, c.importId, c.projectId]);
    await postBill(db, customsId, c.companyId, c.accountant);

    const posted = await getBill(db, c.companyId, customsId);
    const lines = await db.voucherLine.findMany({
      where: { voucherId: posted!.voucher!.id },
      orderBy: { lineNo: "asc" },
      include: { account: { select: { code: true } } },
    });
    assert.deepEqual(
      lines.map((line) => [line.account.code, line.debit.toString(), line.credit.toString(), line.projectId === c.projectId]),
      [
        ["5200", "57921.84", "0", true],
        ["1410", "868827.6", "0", false],
        ["1410", "289609.2", "0", false],
        ["1440", "289609.2", "0", false],
        ["2100", "0", "1505967.84", true],
      ],
    );

    // The C&F agent's commission carries VAT on its own Mushak 6.3, which is claimed.
    const { id: agentId } = await createDraftBill(
      db,
      {
        companyId: c.companyId,
        supplierId: c.agent,
        supplierInvoiceNo: "SCF-6.3-2201",
        importBillId: c.importId,
        date: "2026-12-09",
        lines: [
          { costType: "CF_AGENT", description: "Clearing commission", quantity: "1", unitPrice: "20000", vatRateId: c.vat.id, accountId: duty },
          { costType: "PORT_CHARGES", description: "Port and shipping line", quantity: "1", unitPrice: "14078.16", accountId: duty },
        ],
      },
      c.accountant,
    );
    await postBill(db, agentId, c.companyId, c.accountant);

    // A draft landed-cost bill is listed but not counted.
    await createDraftBill(
      db,
      { companyId: c.companyId, supplierId: c.agent, importBillId: c.importId, date: "2026-12-10", lines: [{ costType: "OTHER", description: "Transport", quantity: "1", unitPrice: "9999", accountId: duty }] },
      c.accountant,
    );

    const summary = await landedCostSummary(db, c.companyId, c.importId);
    assert.ok(summary);
    assert.deepEqual(
      [summary.equipmentValue, summary.capitalized, summary.landedTotal, summary.taxesClaimed],
      ["5792184.01", "92000.00", "5884184.01", "1448046.00"],
    );
    const shares = spreadByValue("92000", ["5180096.51", "612087.50"]);
    assert.deepEqual(summary.lines.map((line) => line.share), shares);
    assert.equal(summary.lines[1].perUnit, perUnit("612087.50", shares[1], "2"));
    const landedSum = summary.lines.reduce((acc, line) => acc + toPaisa(line.landed), 0n);
    assert.equal(fromPaisa(landedSum), summary.landedTotal);
    assert.deepEqual(summary.bills.map((b) => b.status), ["POSTED", "POSTED", "DRAFT"]);
  });

  test("landed-cost bills are checked", async () => {
    const c = await setup();
    const base: BillInput = {
      companyId: c.companyId,
      supplierId: c.customs,
      importBillId: c.importId,
      date: "2026-12-08",
      lines: [{ costType: "CUSTOMS_DUTY", description: "Duty", quantity: "1", unitPrice: "100", accountId: c.account("5200") }],
    };
    await rejectsWith(createDraftBill(db, { ...base, lines: [{ ...base.lines[0], costType: "" }] }, c.accountant), "INVALID_INPUT", /what the cost is for/);
    await rejectsWith(
      createDraftBill(db, { ...base, lines: [{ ...base.lines[0], costType: "IMPORT_VAT", vatRateId: c.vat.id }] }, c.accountant),
      "INVALID_INPUT",
      /no VAT of its own/,
    );
    await rejectsWith(createDraftBill(db, { ...base, supplierId: c.jinko, fxRate: "120" }, c.accountant), "INVALID_INPUT", /paid in Taka/);
    await rejectsWith(createDraftBill(db, { ...base, importBillId: null, lines: base.lines }, c.accountant), "INVALID_INPUT", /only a landed-cost bill/);

    // Only a posted foreign bill can be the import.
    const { id: local } = await createDraftBill(
      db,
      { companyId: c.companyId, supplierId: c.agent, date: "2026-12-08", lines: [{ description: "Misc", quantity: "1", unitPrice: "10", accountId: c.account("5600") }] },
      c.accountant,
    );
    await rejectsWith(createDraftBill(db, { ...base, importBillId: local }, c.accountant), "INVALID_INPUT", /posted foreign bill/);
  });
});
