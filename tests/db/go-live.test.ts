import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { lockPeriod } from "../../src/modules/ledger/periods.ts";
import { createDraftVoucher, postOpeningBalances, postVoucher } from "../../src/modules/ledger/vouchers.ts";
import { createCustomer } from "../../src/modules/parties/customers.ts";
import { compareWithOldBooks, goLiveChecklist, signOffGoLive } from "../../src/modules/setup/go-live.ts";
import { recordOpeningAdvance, recordOpeningInvoice } from "../../src/modules/setup/opening-documents.ts";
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

const GO_LIVE = "2026-10-01";
const OLD_TB = "Code,Account,Debit,Credit\n1130,Bank,\"8,50,000\",\n1210,Debtors,230000,\n3100,Capital,,\"10,80,000\"\n,Grand Total,1080000,1080000\n";

/** A company going live on 1 October, three months into the fiscal year, with one unpaid invoice. */
async function setup() {
  const c = await createTestCompany();
  await db.company.update({ where: { id: c.companyId }, data: { bin: "004567891-0101", address: "Banani, Dhaka" } });
  await db.user.updateMany({ where: { id: { in: [c.admin.id, c.secondAdmin.id, c.accountant.id] } }, data: { twoFactorEnabled: true } });
  const { id: meghna } = await createCustomer(db, { companyId: c.companyId, name: "Meghna Dyeing", customerType: "INDUSTRIAL" }, c.accountant);
  await recordOpeningInvoice(db, { companyId: c.companyId, goLiveDate: GO_LIVE, customerId: meghna, number: "INV-1", date: "2026-09-10", amount: "230000" }, c.accountant);
  await postOpeningBalances(
    db,
    {
      companyId: c.companyId,
      date: GO_LIVE,
      lines: [
        { accountId: c.account("1130"), debit: "850000" },
        { accountId: c.account("3900"), debit: "230000" },
        { accountId: c.account("3100"), credit: "1080000" },
      ],
    },
    c.admin,
  );
  return { ...c, meghna };
}

const item = (list: Awaited<ReturnType<typeof goLiveChecklist>>, key: string) => list.items.find((i) => i.key === key)!;

describe("go-live", () => {
  test("the checklist ticks off as the work is done, then the accounts team signs", async () => {
    const c = await setup();
    let list = await goLiveChecklist(db, c.companyId);
    assert.equal(list.date, GO_LIVE);
    assert.deepEqual(
      ["company", "users", "banks", "opening", "clearing", "vat", "periods", "trial-balance"].map((k) => [k, item(list, k).ok]),
      [
        ["company", true],
        ["users", true],
        ["banks", true],
        ["opening", true],
        ["clearing", true],
        ["vat", true],
        ["periods", false],
        ["trial-balance", false],
      ],
    );
    assert.match(item(list, "periods").detail, /Jul 2026, Aug 2026, Sep 2026/);
    await rejectsWith(signOffGoLive(db, c.companyId, null, c.accountant), "INVALID_INPUT", /Months before go-live locked/);

    for (const period of await db.fiscalPeriod.findMany({ where: { companyId: c.companyId, endDate: { lt: new Date("2026-10-01") } } })) {
      await lockPeriod(db, period.id, c.companyId, c.admin);
    }

    // A wrong old figure shows as a difference; the right file agrees.
    const wrong = await compareWithOldBooks(
      db,
      { companyId: c.companyId, kind: "TRIAL_BALANCE", asOf: GO_LIVE, openingOnly: true, fileName: "tb.csv", text: OLD_TB.replace('"8,50,000"', "840000") },
      c.accountant,
    );
    assert.deepEqual([wrong.differences, wrong.result.rows[0].key, wrong.result.rows[0].difference], [1, "1130", "10000.00"]);
    const right = await compareWithOldBooks(db, { companyId: c.companyId, kind: "TRIAL_BALANCE", asOf: GO_LIVE, openingOnly: true, text: OLD_TB }, c.accountant);
    assert.deepEqual([right.differences, right.matched], [0, 3]);

    list = await goLiveChecklist(db, c.companyId);
    assert.equal(list.readyToSign, true);
    assert.equal(item(list, "signoff").ok, false);
    await rejectsWith(signOffGoLive(db, c.companyId, null, c.assistant), "NOT_ALLOWED");
    await signOffGoLive(db, c.companyId, "Tested a month of invoices and receipts", c.accountant);
    assert.equal((await goLiveChecklist(db, c.companyId)).live, false);
    await signOffGoLive(db, c.companyId, null, c.admin);
    list = await goLiveChecklist(db, c.companyId);
    assert.deepEqual([item(list, "signoff").ok, list.live], [true, true]);
    assert.match(item(list, "signoff").detail, /Signed by/);
  });

  test("a later opening entry calls for a fresh comparison", async () => {
    const c = await setup();
    await compareWithOldBooks(db, { companyId: c.companyId, kind: "TRIAL_BALANCE", asOf: GO_LIVE, openingOnly: true, text: OLD_TB }, c.accountant);
    assert.equal(item(await goLiveChecklist(db, c.companyId), "trial-balance").ok, true);
    await recordOpeningAdvance(db, { companyId: c.companyId, goLiveDate: GO_LIVE, kind: "CUSTOMER", partyId: c.meghna, amount: "1000" }, c.accountant);
    const list = await goLiveChecklist(db, c.companyId);
    assert.deepEqual([item(list, "trial-balance").ok, item(list, "clearing").ok], [false, false]);
    assert.match(item(list, "trial-balance").detail, /changed after the last comparison/);
  });

  test("party balances by name, and the parallel run against everything posted", async () => {
    const c = await setup();
    const customers = await compareWithOldBooks(
      db,
      { companyId: c.companyId, kind: "CUSTOMERS", asOf: GO_LIVE, openingOnly: true, text: "Customer,Outstanding\nmeghna dyeing,\"2,30,000\"\nGhost Traders,5000\n" },
      c.accountant,
    );
    assert.deepEqual(
      customers.result.rows.map((r) => [r.label, r.status]),
      [
        ["Ghost Traders", "ONLY_OLD"],
        ["Meghna Dyeing", "MATCH"],
      ],
    );

    // October: ৳20,000 rent from the bank. The month-end trial balance must include it.
    const { id } = await createDraftVoucher(
      db,
      { companyId: c.companyId, type: "PAYMENT", date: "2026-10-15", narration: "Rent", lines: [{ accountId: c.account("6200"), debit: "20000" }, { accountId: c.account("1130"), credit: "20000" }] },
      c.accountant,
    );
    await postVoucher(db, id, c.companyId, c.accountant);
    const monthEnd = "Code,Balance\n1130,830000 Dr\n1210,230000 Dr\n3100,1080000 Cr\n6200,20000 Dr\n";
    const parallel = await compareWithOldBooks(db, { companyId: c.companyId, kind: "TRIAL_BALANCE", asOf: "2026-10-31", openingOnly: false, text: monthEnd }, c.auditor);
    assert.equal(parallel.differences, 0);
    const openingView = await compareWithOldBooks(db, { companyId: c.companyId, kind: "TRIAL_BALANCE", asOf: "2026-10-31", openingOnly: true, text: monthEnd }, c.auditor);
    assert.equal(openingView.differences, 2); // the rent and the bank movement are not opening balances

    await rejectsWith(
      compareWithOldBooks(db, { companyId: c.companyId, kind: "CUSTOMERS", asOf: GO_LIVE, openingOnly: true, text: "Customer\nX\n" }, c.accountant),
      "INVALID_INPUT",
      /no Balance column/,
    );
  });
});
