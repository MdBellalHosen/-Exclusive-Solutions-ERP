import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { trialBalance } from "../../src/modules/ledger/balances.ts";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { addFiscalYear, lockPeriod, unlockPeriod } from "../../src/modules/ledger/periods.ts";
import {
  cancelVoucher,
  createDraftVoucher,
  postVoucher,
  reverseVoucher,
  submitVoucher,
  updateDraftVoucher,
} from "../../src/modules/ledger/vouchers.ts";
import type { VoucherInput } from "../../src/modules/ledger/types.ts";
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

/** Rent paid from the bank: Dr Office rent, Cr Bank. */
function rentPayment(c: TestCompany, amount: string, date = "2026-12-10"): VoucherInput {
  return {
    companyId: c.companyId,
    type: "PAYMENT",
    date,
    narration: "Office rent",
    lines: [
      { accountId: c.account("6200"), debit: amount },
      { accountId: c.account("1130"), credit: amount },
    ],
  };
}

describe("drafts", () => {
  test("a balanced draft is saved with its lines; an unbalanced one is refused", async () => {
    const c = await createTestCompany();
    const { id } = await createDraftVoucher(db, rentPayment(c, "45000"), c.assistant);

    const voucher = await db.voucher.findUniqueOrThrow({ where: { id }, include: { lines: true } });
    assert.equal(voucher.status, "DRAFT");
    assert.equal(voucher.number, null);
    assert.equal(voucher.totalAmount.toString(), "45000");
    assert.equal(voucher.lines.length, 2);

    const unbalanced = rentPayment(c, "45000");
    unbalanced.lines[1] = { accountId: c.account("1130"), credit: "40000" };
    await rejectsWith(createDraftVoucher(db, unbalanced, c.assistant), "UNBALANCED", /45000\.00.*40000\.00/);
  });

  test("group accounts, wrong voucher types and auditors are refused", async () => {
    const c = await createTestCompany();

    const toGroup = rentPayment(c, "100");
    toGroup.lines[0] = { accountId: c.account("6000"), debit: "100" };
    await rejectsWith(createDraftVoucher(db, toGroup, c.accountant), "INVALID_ACCOUNT", /group/);

    const noMoneyOut: VoucherInput = {
      ...rentPayment(c, "100"),
      lines: [
        { accountId: c.account("6200"), debit: "100" },
        { accountId: c.account("2100"), credit: "100" },
      ],
    };
    await rejectsWith(createDraftVoucher(db, noMoneyOut, c.accountant), "INVALID_INPUT", /cash, bank or wallet/);

    const badContra: VoucherInput = {
      ...rentPayment(c, "100"),
      type: "CONTRA",
      lines: [
        { accountId: c.account("1110"), debit: "100" },
        { accountId: c.account("2100"), credit: "100" },
      ],
    };
    await rejectsWith(createDraftVoucher(db, badContra, c.accountant), "INVALID_INPUT", /contra/i);

    await rejectsWith(createDraftVoucher(db, rentPayment(c, "100"), c.auditor), "NOT_ALLOWED");
  });

  test("a date outside any fiscal year is refused", async () => {
    const c = await createTestCompany();
    await rejectsWith(
      createDraftVoucher(db, rentPayment(c, "100", "2030-01-15"), c.accountant),
      "NO_FISCAL_YEAR",
      /15\/01\/2030/,
    );
  });

  test("drafts can be edited, submitted and cancelled; posted vouchers cannot be edited", async () => {
    const c = await createTestCompany();
    const { id } = await createDraftVoucher(db, rentPayment(c, "1000"), c.assistant);

    await updateDraftVoucher(db, id, rentPayment(c, "1200"), c.assistant);
    const edited = await db.voucher.findUniqueOrThrow({ where: { id } });
    assert.equal(edited.totalAmount.toString(), "1200");

    await submitVoucher(db, id, c.companyId, c.assistant);
    await rejectsWith(updateDraftVoucher(db, id, rentPayment(c, "1300"), c.assistant), "INVALID_STATUS");

    const other = await createDraftVoucher(db, rentPayment(c, "50"), c.assistant);
    await cancelVoucher(db, other.id, c.companyId, c.assistant);
    await rejectsWith(postVoucher(db, other.id, c.companyId, c.accountant), "INVALID_STATUS");
  });
});

describe("posting", () => {
  test("posting numbers the voucher and writes ledger entries, monthly balances and an audit record", async () => {
    const c = await createTestCompany();
    const { id } = await createDraftVoucher(db, rentPayment(c, "45000"), c.accountant);

    const posted = await postVoucher(db, id, c.companyId, c.accountant);
    assert.equal(posted.number, "PV-2627-00001");

    const voucher = await db.voucher.findUniqueOrThrow({ where: { id } });
    assert.equal(voucher.status, "POSTED");
    assert.ok(voucher.postedAt);
    assert.equal(voucher.approvedById, null);

    const entries = await db.ledgerEntry.findMany({ where: { voucherId: id }, orderBy: { debit: "desc" } });
    assert.equal(entries.length, 2);
    assert.equal(entries[0].accountId, c.account("6200"));
    assert.equal(entries[0].debit.toString(), "45000");
    assert.equal(entries[1].accountId, c.account("1130"));
    assert.equal(entries[1].credit.toString(), "45000");

    const december = await periodFor(c.companyId, "2026-12-10");
    const bank = await db.monthlyBalance.findUniqueOrThrow({
      where: { accountId_fiscalPeriodId: { accountId: c.account("1130"), fiscalPeriodId: december.id } },
    });
    assert.equal(bank.credit.toString(), "45000");

    const audit = await db.auditLog.findFirst({ where: { entityId: id, action: "POST" } });
    assert.ok(audit);

    await rejectsWith(postVoucher(db, id, c.companyId, c.accountant), "INVALID_STATUS");
  });

  test("numbers run per voucher type and have no gaps, even when posting at the same time", async () => {
    const c = await createTestCompany();
    const drafts = await Promise.all(
      ["100", "200", "300", "400", "500"].map((amount) => createDraftVoucher(db, rentPayment(c, amount), c.accountant)),
    );
    const posted = await Promise.all(drafts.map(({ id }) => postVoucher(db, id, c.companyId, c.accountant)));
    assert.deepEqual(
      posted.map((p) => p.number).sort(),
      ["PV-2627-00001", "PV-2627-00002", "PV-2627-00003", "PV-2627-00004", "PV-2627-00005"],
    );

    const journal = await createDraftVoucher(
      db,
      {
        companyId: c.companyId,
        type: "JOURNAL",
        date: "2026-12-31",
        narration: "Depreciation",
        lines: [
          { accountId: c.account("6700"), debit: "5000" },
          { accountId: c.account("1590"), credit: "5000" },
        ],
      },
      c.accountant,
    );
    const postedJournal = await postVoucher(db, journal.id, c.companyId, c.accountant);
    assert.equal(postedJournal.number, "JV-2627-00001");
  });

  test("an assistant cannot post; a large payment needs a second Admin", async () => {
    const c = await createTestCompany();
    const small = await createDraftVoucher(db, rentPayment(c, "500"), c.assistant);
    await rejectsWith(postVoucher(db, small.id, c.companyId, c.assistant), "NOT_ALLOWED", /cannot post/);

    const large = await createDraftVoucher(db, rentPayment(c, "250000"), c.admin);
    await rejectsWith(postVoucher(db, large.id, c.companyId, c.accountant), "NOT_ALLOWED", /Admin's approval/);
    await rejectsWith(postVoucher(db, large.id, c.companyId, c.admin), "NOT_ALLOWED", /your own/);

    await postVoucher(db, large.id, c.companyId, c.secondAdmin);
    const voucher = await db.voucher.findUniqueOrThrow({ where: { id: large.id } });
    assert.equal(voucher.approvedById, c.secondAdmin.id);
  });

  test("nothing posts into a locked month until an Admin unlocks it with a reason", async () => {
    const c = await createTestCompany();
    const december = await periodFor(c.companyId, "2026-12-10");

    await rejectsWith(lockPeriod(db, december.id, c.companyId, c.accountant), "NOT_ALLOWED");
    await lockPeriod(db, december.id, c.companyId, c.admin);

    const { id } = await createDraftVoucher(db, rentPayment(c, "1000"), c.accountant);
    await rejectsWith(postVoucher(db, id, c.companyId, c.accountant), "PERIOD_LOCKED", /Dec 2026 is locked/);

    await rejectsWith(unlockPeriod(db, december.id, c.companyId, c.admin, "  "), "INVALID_INPUT");
    await unlockPeriod(db, december.id, c.companyId, c.admin, "Missed rent bill");
    const posted = await postVoucher(db, id, c.companyId, c.accountant);
    assert.equal(posted.number, "PV-2627-00001");

    const unlock = await db.auditLog.findFirst({ where: { entityId: december.id, action: "UNLOCK" } });
    assert.equal(unlock?.reason, "Missed rent bill");
  });

  test("the books always balance", async () => {
    const c = await createTestCompany();
    for (const amount of ["45000", "1234.56", "0.01"]) {
      const { id } = await createDraftVoucher(db, rentPayment(c, amount), c.accountant);
      await postVoucher(db, id, c.companyId, c.accountant);
    }
    const tb = await trialBalance(db, c.companyId);
    assert.equal(tb.totalDebit, tb.totalCredit);
    assert.equal(tb.totalDebit, "46234.57");
    const bank = tb.rows.find((row) => row.code === "1130");
    assert.equal(bank?.balance, "-46234.57");
  });
});

describe("reversals", () => {
  test("a reversal swaps every line, cancels the balances and links both vouchers", async () => {
    const c = await createTestCompany();
    const { id } = await createDraftVoucher(db, rentPayment(c, "45000"), c.accountant);
    const original = await postVoucher(db, id, c.companyId, c.accountant);

    const reversal = await reverseVoucher(db, id, c.companyId, c.accountant, {
      date: "2026-12-12",
      reason: "Paid twice by mistake",
    });
    assert.equal(reversal.number, "JV-2627-00001");

    const saved = await db.voucher.findUniqueOrThrow({ where: { id: reversal.id } });
    assert.equal(saved.reversalOfId, id);
    assert.equal(saved.reference, original.number);
    assert.match(saved.narration ?? "", /Paid twice by mistake/);

    const tb = await trialBalance(db, c.companyId);
    for (const row of tb.rows) assert.equal(row.balance, "0.00", row.code);

    await rejectsWith(
      reverseVoucher(db, id, c.companyId, c.accountant, { date: "2026-12-12", reason: "again" }),
      "ALREADY_REVERSED",
    );
  });

  test("drafts cannot be reversed, a reason is required, and assistants cannot reverse", async () => {
    const c = await createTestCompany();
    const { id } = await createDraftVoucher(db, rentPayment(c, "100"), c.accountant);
    await rejectsWith(
      reverseVoucher(db, id, c.companyId, c.accountant, { date: "2026-12-12", reason: "x" }),
      "INVALID_STATUS",
    );
    await rejectsWith(
      reverseVoucher(db, id, c.companyId, c.accountant, { date: "2026-12-12", reason: " " }),
      "INVALID_INPUT",
    );
    await rejectsWith(
      reverseVoucher(db, id, c.companyId, c.assistant, { date: "2026-12-12", reason: "x" }),
      "NOT_ALLOWED",
    );
  });
});

describe("fiscal years", () => {
  test("an Admin adds the next fiscal year once", async () => {
    const c = await createTestCompany();
    const next = await addFiscalYear(db, c.companyId, "2027-07-01", c.admin);
    assert.equal(next.label, "2027-28");
    assert.equal(await db.fiscalPeriod.count({ where: { fiscalYearId: next.id } }), 12);
    await rejectsWith(addFiscalYear(db, c.companyId, "2027-08-01", c.admin), "INVALID_INPUT", /already exists/);
    await rejectsWith(addFiscalYear(db, c.companyId, "2028-07-01", c.accountant), "NOT_ALLOWED");
  });
});
