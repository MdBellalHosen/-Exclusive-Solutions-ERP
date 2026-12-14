import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { trialBalance } from "../../src/modules/ledger/balances.ts";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { lockPeriod } from "../../src/modules/ledger/periods.ts";
import { reverseVoucher } from "../../src/modules/ledger/vouchers.ts";
import { createCustomer, setCustomerActive } from "../../src/modules/parties/customers.ts";
import {
  cancelInvoice,
  createDraftInvoice,
  postInvoice,
  updateDraftInvoice,
  type InvoiceInput,
} from "../../src/modules/sales/invoices.ts";
import { createTestCompany, db, periodFor, type TestCompany } from "./helpers.ts";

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
  const vat15 = await db.taxRate.findFirstOrThrow({ where: { companyId: c.companyId, code: "VAT-STD" } });
  return { ...c, customerId, vat15: vat15.id };
}

function panels(c: TestCompany & { customerId: string; vat15: string }, extra: Partial<InvoiceInput> = {}): InvoiceInput {
  return {
    companyId: c.companyId,
    customerId: c.customerId,
    date: "2026-12-10",
    dueDate: "2027-01-09",
    lines: [
      {
        description: "TW Solar 585 W panel",
        quantity: "3",
        unit: "pcs",
        unitPrice: "17400",
        vatRateId: c.vat15,
        incomeAccountId: c.account("4300"),
      },
      {
        description: "Installation",
        quantity: "1",
        unitPrice: "25000",
        incomeAccountId: c.account("4100"),
      },
    ],
    ...extra,
  };
}

describe("sales invoices", () => {
  test("a draft works out VAT and totals; posting gives the Mushak serial and the sales voucher", async () => {
    const c = await setup();
    const { id } = await createDraftInvoice(db, panels(c), c.assistant);

    const draft = await db.invoice.findUniqueOrThrow({ where: { id }, include: { lines: true } });
    assert.equal(draft.status, "DRAFT");
    assert.match(draft.number, /^DRAFT-/);
    assert.equal(draft.subtotal.toString(), "77200");
    assert.equal(draft.vatTotal.toString(), "7830");
    assert.equal(draft.total.toString(), "85030");

    await rejectsWith(postInvoice(db, id, c.companyId, c.assistant), "NOT_ALLOWED");
    const posted = await postInvoice(db, id, c.companyId, c.accountant);
    assert.equal(posted.number, "INV-2627-00001");
    assert.equal(posted.voucherNumber, "SV-2627-00001");

    const invoice = await db.invoice.findUniqueOrThrow({ where: { id } });
    assert.equal(invoice.status, "POSTED");
    assert.equal(invoice.mushakNumber, "INV-2627-00001");

    const entries = await db.ledgerEntry.findMany({
      where: { voucherId: invoice.voucherId ?? "" },
      include: { account: { select: { code: true } } },
    });
    const byCode = Object.fromEntries(entries.map((e) => [e.account.code, { dr: e.debit.toString(), cr: e.credit.toString() }]));
    assert.deepEqual(byCode, {
      "1210": { dr: "85030", cr: "0" },
      "4300": { dr: "0", cr: "52200" },
      "4100": { dr: "0", cr: "25000" },
      "2210": { dr: "0", cr: "7830" },
    });
    const receivable = entries.find((e) => e.account.code === "1210");
    assert.equal(receivable?.partyId, c.customerId);

    const second = await createDraftInvoice(db, panels(c), c.accountant);
    assert.equal((await postInvoice(db, second.id, c.companyId, c.accountant)).number, "INV-2627-00002");

    const tb = await trialBalance(db, c.companyId);
    assert.equal(tb.totalDebit, tb.totalCredit);
  });

  test("retention is held in its own receivable", async () => {
    const c = await setup();
    const { id } = await createDraftInvoice(db, panels(c, { retentionPercent: "5" }), c.accountant);
    await postInvoice(db, id, c.companyId, c.accountant);
    const invoice = await db.invoice.findUniqueOrThrow({ where: { id } });
    assert.equal(invoice.retentionAmount.toString(), "4251.5");

    const tb = await trialBalance(db, c.companyId);
    const balance = (code: string) => tb.rows.find((row) => row.code === code)?.balance;
    assert.equal(balance("1210"), "80778.50");
    assert.equal(balance("1220"), "4251.50");
  });

  test("drafts can be edited or cancelled; posted invoices cannot", async () => {
    const c = await setup();
    const { id } = await createDraftInvoice(db, panels(c), c.assistant);
    await updateDraftInvoice(db, id, panels(c, { notes: "Delivered to site" }), c.assistant);
    assert.equal((await db.invoice.findUniqueOrThrow({ where: { id } })).notes, "Delivered to site");

    await postInvoice(db, id, c.companyId, c.accountant);
    await rejectsWith(updateDraftInvoice(db, id, panels(c), c.assistant), "INVALID_STATUS");
    await rejectsWith(cancelInvoice(db, id, c.companyId, c.assistant), "INVALID_STATUS", /credit note/);

    const other = await createDraftInvoice(db, panels(c), c.assistant);
    await cancelInvoice(db, other.id, c.companyId, c.assistant);
    await rejectsWith(postInvoice(db, other.id, c.companyId, c.accountant), "INVALID_STATUS");
  });

  test("the sales voucher cannot be reversed from the voucher screen", async () => {
    const c = await setup();
    const { id } = await createDraftInvoice(db, panels(c), c.accountant);
    await postInvoice(db, id, c.companyId, c.accountant);
    const invoice = await db.invoice.findUniqueOrThrow({ where: { id } });
    await rejectsWith(
      reverseVoucher(db, invoice.voucherId ?? "", c.companyId, c.accountant, { date: "2026-12-11", reason: "x" }),
      "INVALID_INPUT",
      /credit or debit note/,
    );
  });

  test("checks: company BIN, active customer, income accounts, VAT rate dates, open month", async () => {
    const c = await setup();

    await db.company.update({ where: { id: c.companyId }, data: { bin: null } });
    const noBin = await createDraftInvoice(db, panels(c), c.accountant);
    await rejectsWith(postInvoice(db, noBin.id, c.companyId, c.accountant), "INVALID_INPUT", /company BIN/);
    await db.company.update({ where: { id: c.companyId }, data: { bin: "004567891-0101" } });

    const wrongAccount = panels(c);
    wrongAccount.lines[0].incomeAccountId = c.account("1130");
    await rejectsWith(createDraftInvoice(db, wrongAccount, c.accountant), "INVALID_ACCOUNT", /income account/);

    const future = await db.taxRate.create({
      data: { companyId: c.companyId, code: "VAT-NEW", name: "Future rate", kind: "VAT", rate: "10", effectiveFrom: new Date("2027-07-01T00:00:00Z") },
    });
    const notYet = panels(c);
    notYet.lines[0].vatRateId = future.id;
    await rejectsWith(createDraftInvoice(db, notYet, c.accountant), "INVALID_INPUT", /not in effect/);

    await rejectsWith(createDraftInvoice(db, panels(c, { dueDate: "2026-12-01" }), c.accountant), "INVALID_INPUT", /due date/);

    const december = await periodFor(c.companyId, "2026-12-10");
    const draft = await createDraftInvoice(db, panels(c), c.accountant);
    await lockPeriod(db, december.id, c.companyId, c.admin);
    await rejectsWith(postInvoice(db, draft.id, c.companyId, c.accountant), "PERIOD_LOCKED");

    await setCustomerActive(db, c.customerId, c.companyId, false, c.accountant);
    await rejectsWith(createDraftInvoice(db, panels(c), c.accountant), "INVALID_INPUT", /inactive/);
  });
});
