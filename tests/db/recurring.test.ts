import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { attachToVoucher, listAttachments } from "../../src/modules/expenses/attachments.ts";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { addFiscalYear } from "../../src/modules/ledger/periods.ts";
import { createRecurringFromVoucher, generateDueVouchers, listRecurring, setRecurringActive } from "../../src/modules/ledger/recurring.ts";
import { createDraftVoucher, postVoucher } from "../../src/modules/ledger/vouchers.ts";
import { reminders } from "../../src/modules/reports/reminders.ts";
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

/** November's office rent, entered and posted once. */
async function setup() {
  const c = await createTestCompany();
  const { id: rent } = await createDraftVoucher(
    db,
    {
      companyId: c.companyId,
      type: "PAYMENT",
      date: "2026-11-05",
      narration: "Office rent, Banani",
      lines: [
        { accountId: c.account("6200"), debit: "45000", narration: "Rent" },
        { accountId: c.account("1130"), credit: "45000" },
      ],
    },
    c.accountant,
  );
  await postVoucher(db, rent, c.companyId, c.accountant);
  return { ...c, rent };
}

const drafts = (companyId: string) =>
  db.voucher.findMany({ where: { companyId, status: "DRAFT" }, orderBy: { date: "asc" }, include: { lines: { orderBy: { lineNo: "asc" } } } });

describe("recurring vouchers", () => {
  test("a voucher repeats monthly as drafts, catching up missed months, never twice", async () => {
    const c = await setup();
    const { nextDate } = await createRecurringFromVoucher(db, { companyId: c.companyId, voucherId: c.rent, name: "Office rent", dayOfMonth: 5, startDate: "2026-11-06" }, c.accountant);
    assert.equal(nextDate, "2026-12-05");

    const first = await generateDueVouchers(db, c.companyId, "2026-12-16", c.accountant);
    assert.deepEqual([first.created.map((x) => x.date), first.failed], [["2026-12-05"], []]);
    const [draft] = await drafts(c.companyId);
    assert.deepEqual(
      [draft.reference, draft.narration, draft.totalAmount.toString(), draft.lines.map((l) => [l.debit.toString(), l.credit.toString(), l.narration])],
      ["Recurring: Office rent", "Office rent, Banani (2026-12)", "45000", [["45000", "0", "Rent"], ["0", "45000", null]]],
    );
    assert.equal((await generateDueVouchers(db, c.companyId, "2026-12-16", c.accountant)).created.length, 0);

    const later = await generateDueVouchers(db, c.companyId, "2027-03-10");
    assert.deepEqual(later.created.map((x) => x.date), ["2027-01-05", "2027-02-05", "2027-03-05"]);
    const [template] = await listRecurring(db, c.companyId);
    assert.deepEqual([template.nextDate, template.active, template.amount], ["2027-04-05", true, "45000.00"]);
  });

  test("month-end days, an end date, pausing and failures", async () => {
    const c = await setup();
    await createRecurringFromVoucher(
      db,
      { companyId: c.companyId, voucherId: c.rent, name: "Depreciation", dayOfMonth: 31, startDate: "2027-01-01", endDate: "2027-02-28" },
      c.accountant,
    );
    const made = await generateDueVouchers(db, c.companyId, "2027-06-30", c.accountant);
    assert.deepEqual(made.created.map((x) => x.date), ["2027-01-31", "2027-02-28"]);
    assert.equal((await listRecurring(db, c.companyId))[0].active, false);

    const { id: rent } = await createRecurringFromVoucher(db, { companyId: c.companyId, voucherId: c.rent, name: "Rent", dayOfMonth: 5, startDate: "2026-12-01" }, c.accountant);
    await setRecurringActive(db, rent, c.companyId, false, c.accountant);
    assert.equal((await generateDueVouchers(db, c.companyId, "2026-12-16", c.accountant)).created.length, 0);

    // A month that cannot be drafted (no fiscal year yet) waits until it is fixed.
    await createRecurringFromVoucher(db, { companyId: c.companyId, voucherId: c.rent, name: "Rent next year", dayOfMonth: 5, startDate: "2027-07-01" }, c.accountant);
    const failed = await generateDueVouchers(db, c.companyId, "2027-07-10", c.accountant);
    assert.equal(failed.created.length, 0);
    assert.deepEqual(failed.failed.map((f) => f.template), ["Rent next year"]);
    assert.match(failed.failed[0].message, /^2027-07-05: /);
    await addFiscalYear(db, c.companyId, "2027-07-05", c.admin);
    assert.deepEqual((await generateDueVouchers(db, c.companyId, "2027-07-10", c.accountant)).created.map((x) => x.date), ["2027-07-05"]);

    // The nightly run drafts as the person who set it up, while they still may.
    await db.user.update({ where: { id: c.accountant.id }, data: { active: false } });
    const nightly = await generateDueVouchers(db, c.companyId, "2027-08-10");
    assert.match(nightly.failed[0].message, /can no longer make vouchers/);
  });

  test("bad set-ups are refused", async () => {
    const c = await setup();
    const base = { companyId: c.companyId, voucherId: c.rent, name: "Rent", dayOfMonth: 5, startDate: "2027-01-01" };
    await rejectsWith(createRecurringFromVoucher(db, { ...base, dayOfMonth: 32 }, c.accountant), "INVALID_INPUT", /1 to 31/);
    await rejectsWith(createRecurringFromVoucher(db, { ...base, endDate: "2026-12-31" }, c.accountant), "INVALID_INPUT", /ends before/);
    await rejectsWith(createRecurringFromVoucher(db, { ...base, name: " " }, c.accountant), "INVALID_INPUT", /short name/);
    await rejectsWith(createRecurringFromVoucher(db, base, c.auditor), "NOT_ALLOWED");
  });
});

describe("voucher attachments and reminders", () => {
  test("a receipt photo can be kept with any voucher", async () => {
    const c = await setup();
    const photo = { name: "rent-receipt.jpg", type: "image/jpeg", bytes: new Uint8Array([0xff, 0xd8, 0xff, 1, 2]) };
    await attachToVoucher(db, { companyId: c.companyId, voucherId: c.rent, file: photo }, c.assistant);
    assert.deepEqual((await listAttachments(db, c.companyId, "voucher", c.rent)).map((a) => a.fileName), ["rent-receipt.jpg"]);
    await rejectsWith(attachToVoucher(db, { companyId: c.companyId, voucherId: c.rent, file: photo }, c.auditor), "NOT_ALLOWED");
    await rejectsWith(attachToVoucher(db, { companyId: c.companyId, voucherId: c.rent, file: { ...photo, type: "text/html" } }, c.assistant), "INVALID_INPUT");
  });

  test("the dashboard lists what needs attention", async () => {
    const c = await setup();
    await createRecurringFromVoucher(db, { companyId: c.companyId, voucherId: c.rent, name: "Rent", dayOfMonth: 5, startDate: "2026-12-01" }, c.accountant);
    let list = await reminders(db, c.companyId, "2027-01-10", c.accountant);
    assert.deepEqual(
      list.map((r) => [r.key, r.text, r.urgent]),
      [
        ["recurring-due", "1 recurring voucher due: make the drafts", false],
        ["vat", "VAT return (Mushak 9.1) for December is due by the 15th", true],
      ],
    );
    await generateDueVouchers(db, c.companyId, "2026-12-16", c.accountant);
    list = await reminders(db, c.companyId, "2026-12-20", c.accountant);
    assert.deepEqual(list.map((r) => r.key), ["recurring-drafts"]);
    assert.deepEqual((await reminders(db, c.companyId, "2026-12-20", c.assistant)).map((r) => r.key), ["recurring-drafts"]);
    // November is still open more than two weeks after it ended.
    assert.deepEqual((await reminders(db, c.companyId, "2026-12-20", c.admin)).map((r) => r.key), ["recurring-drafts", "periods"]);
  });
});
