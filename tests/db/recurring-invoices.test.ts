import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { toDbDate } from "../../src/lib/dates.ts";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { createCustomer, setCustomerActive } from "../../src/modules/parties/customers.ts";
import { reminders } from "../../src/modules/reports/reminders.ts";
import { cancelInvoice, createDraftInvoice, postInvoice, type InvoiceInput } from "../../src/modules/sales/invoices.ts";
import {
  createRecurringFromInvoice,
  dueRecurringInvoiceCount,
  generateDueInvoices,
  listRecurringInvoices,
  setRecurringInvoiceActive,
} from "../../src/modules/sales/recurring-invoices.ts";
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

async function setup() {
  const c = await createTestCompany();
  await db.company.update({ where: { id: c.companyId }, data: { bin: "004567891-0101" } });
  const { id: customerId } = await createCustomer(
    db,
    { companyId: c.companyId, name: "Bogura Cold Storage Ltd.", customerType: "INDUSTRIAL", bin: "001112223-0101" },
    c.accountant,
  );
  const vat = await db.taxRate.findFirstOrThrow({ where: { companyId: c.companyId, code: "VAT-STD" } });
  const om = (extra: Partial<InvoiceInput> = {}): InvoiceInput => ({
    companyId: c.companyId,
    customerId,
    date: "2026-12-01",
    dueDate: "2026-12-16",
    notes: "Contract ES-OM-014",
    lines: [
      { description: "O&M, 100 kW hybrid plant, Bogura", quantity: "1", unit: "month", unitPrice: "25000", vatRateId: vat.id, incomeAccountId: c.account("4400") },
    ],
    ...extra,
  });
  return { ...c, customerId, vatId: vat.id, om };
}

const invoicesOf = (recurringInvoiceId: string) =>
  db.invoice.findMany({ where: { recurringInvoiceId }, orderBy: { date: "asc" }, include: { lines: true } });

describe("recurring invoices", () => {
  test("an O&M contract is billed monthly as drafts with the service period, at the VAT rate of the day", async () => {
    const c = await setup();
    const { id: source } = await createDraftInvoice(db, c.om(), c.assistant);
    await postInvoice(db, source, c.companyId, c.accountant);
    const { id, nextDate } = await createRecurringFromInvoice(
      db,
      { companyId: c.companyId, invoiceId: source, name: "O&M Bogura", everyMonths: 1, dayOfMonth: 1, startDate: "2026-12-02" },
      c.assistant,
    );
    assert.equal(nextDate, "2027-01-01");

    const first = await generateDueInvoices(db, c.companyId, "2027-01-05", c.assistant);
    assert.deepEqual([first.created.map((x) => x.date), first.failed], [["2027-01-01"], []]);
    const [jan] = await invoicesOf(id);
    assert.deepEqual(
      [jan.status, jan.customerId, jan.dueDate?.toISOString().slice(0, 10), jan.notes, jan.subtotal.toString(), jan.vatTotal.toString(), jan.total.toString()],
      ["DRAFT", c.customerId, "2027-01-16", "Contract ES-OM-014\nService period: January 2027", "25000", "3750", "28750"],
    );
    assert.deepEqual(jan.lines.map((l) => [l.description, l.unit, l.incomeAccountId]), [["O&M, 100 kW hybrid plant, Bogura", "month", c.account("4400")]]);
    assert.equal((await generateDueInvoices(db, c.companyId, "2027-01-05", c.assistant)).created.length, 0);

    // The standard rate changes from February; later drafts use the new rate.
    await db.taxRate.update({ where: { id: c.vatId }, data: { effectiveTo: toDbDate("2027-01-31") } });
    await db.taxRate.create({
      data: { companyId: c.companyId, code: "VAT-STD", name: "VAT standard rate", kind: "VAT", rate: "10", effectiveFrom: toDbDate("2027-02-01") },
    });
    const nightly = await generateDueInvoices(db, c.companyId, "2027-03-02");
    assert.deepEqual(nightly.created.map((x) => x.date), ["2027-02-01", "2027-03-01"]);
    const march = (await invoicesOf(id))[2];
    assert.deepEqual([march.vatTotal.toString(), march.notes], ["2500", "Contract ES-OM-014\nService period: March 2027"]);

    const [contract] = await listRecurringInvoices(db, c.companyId);
    assert.deepEqual(
      [contract.nextDate, contract.valueBeforeVat, contract.everyMonths, contract.customer, contract.lastInvoiceId],
      ["2027-04-01", "25000.00", 1, "Bogura Cold Storage Ltd.", march.id],
    );

    // A draft from a contract posts like any other invoice and gets its Mushak serial then.
    const posted = await postInvoice(db, jan.id, c.companyId, c.accountant);
    assert.match(posted.number, /^INV-2627-/);
  });

  test("quarterly and yearly contracts, an end date, pausing and refused set-ups", async () => {
    const c = await setup();
    const { id: source } = await createDraftInvoice(db, c.om({ notes: null }), c.assistant);
    const quarterly = await createRecurringFromInvoice(
      db,
      { companyId: c.companyId, invoiceId: source, name: "Quarterly O&M", everyMonths: 3, dayOfMonth: 31, startDate: "2026-12-20" },
      c.accountant,
    );
    await createRecurringFromInvoice(
      db,
      { companyId: c.companyId, invoiceId: source, name: "Consultancy", everyMonths: 12, dayOfMonth: 15, startDate: "2027-01-01", endDate: "2027-12-31" },
      c.accountant,
    );
    const made = await generateDueInvoices(db, c.companyId, "2027-07-01", c.accountant);
    assert.deepEqual(
      made.created.map((x) => `${x.template} ${x.date}`),
      ["Quarterly O&M 2026-12-31", "Quarterly O&M 2027-03-31", "Quarterly O&M 2027-06-30", "Consultancy 2027-01-15"],
    );
    assert.equal((await invoicesOf(quarterly.id))[0].notes, "Service period: December 2026 to February 2027");
    assert.equal((await invoicesOf(quarterly.id))[0].dueDate?.toISOString().slice(0, 10), "2027-01-15");
    const consultancy = (await listRecurringInvoices(db, c.companyId)).find((x) => x.name === "Consultancy");
    assert.equal(consultancy?.active, false);

    await setRecurringInvoiceActive(db, quarterly.id, c.companyId, false, c.accountant);
    assert.equal(await dueRecurringInvoiceCount(db, c.companyId, "2027-10-01"), 0);
    await rejectsWith(setRecurringInvoiceActive(db, quarterly.id, c.companyId, true, c.auditor), "NOT_ALLOWED");

    const base = { companyId: c.companyId, invoiceId: source, name: "O&M", everyMonths: 1, dayOfMonth: 1, startDate: "2027-01-01" };
    await rejectsWith(createRecurringFromInvoice(db, { ...base, everyMonths: 2 }, c.accountant), "INVALID_INPUT", /how often/);
    await rejectsWith(createRecurringFromInvoice(db, { ...base, endDate: "2026-12-31" }, c.accountant), "INVALID_INPUT", /ends before/);
    await rejectsWith(createRecurringFromInvoice(db, base, c.auditor), "NOT_ALLOWED");
    const { id: retained } = await createDraftInvoice(db, c.om({ retentionPercent: "5" }), c.assistant);
    await rejectsWith(createRecurringFromInvoice(db, { ...base, invoiceId: retained }, c.accountant), "INVALID_INPUT", /retention/);
    const { id: cancelled } = await createDraftInvoice(db, c.om(), c.assistant);
    await cancelInvoice(db, cancelled, c.companyId, c.assistant);
    await rejectsWith(createRecurringFromInvoice(db, { ...base, invoiceId: cancelled }, c.accountant), "INVALID_STATUS");
  });

  test("a bill that cannot be drafted waits, and the dashboard asks for contract invoices", async () => {
    const c = await setup();
    const { id: source } = await createDraftInvoice(db, c.om(), c.assistant);
    const { id } = await createRecurringFromInvoice(
      db,
      { companyId: c.companyId, invoiceId: source, name: "O&M Bogura", everyMonths: 1, dayOfMonth: 1, startDate: "2026-12-02" },
      c.accountant,
    );
    const contractKeys = async (today: string) =>
      (await reminders(db, c.companyId, today, c.accountant)).filter((r) => r.key.startsWith("contract")).map((r) => [r.key, r.text]);
    assert.deepEqual(await contractKeys("2027-01-05"), [["contracts-due", "1 contract to bill: make the draft invoices"]]);

    await setCustomerActive(db, c.customerId, c.companyId, false, c.accountant);
    const failed = await generateDueInvoices(db, c.companyId, "2027-01-05", c.accountant);
    assert.equal(failed.created.length, 0);
    assert.match(failed.failed[0].message, /^2027-01-01: .*inactive/);
    await setCustomerActive(db, c.customerId, c.companyId, true, c.accountant);
    assert.equal((await generateDueInvoices(db, c.companyId, "2027-01-05", c.accountant)).created.length, 1);
    assert.deepEqual(await contractKeys("2027-01-05"), [["contract-drafts", "1 contract invoice to check and post"]]);
    assert.equal((await invoicesOf(id)).length, 1);
  });
});
