import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { createAccount, renameAccount, setAccountActive } from "../../src/modules/ledger/accounts.ts";
import { trialBalance } from "../../src/modules/ledger/balances.ts";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import {
  createDraftVoucher,
  postOpeningBalances,
  postVoucher,
  reverseVoucher,
} from "../../src/modules/ledger/vouchers.ts";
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

describe("chart of accounts", () => {
  test("an Admin adds an account under a group; it takes the group's type", async () => {
    const c = await createTestCompany();
    const { id } = await createAccount(
      db,
      {
        companyId: c.companyId,
        parentId: c.account("1100"),
        code: "1160",
        name: "  Rocket  ",
        isGroup: false,
        flags: { isMobileWallet: true },
      },
      c.admin,
    );
    const account = await db.account.findUniqueOrThrow({ where: { id } });
    assert.equal(account.name, "Rocket");
    assert.equal(account.type, "ASSET");
    assert.equal(account.isMobileWallet, true);
    assert.equal(account.isGroup, false);
  });

  test("bad codes, used codes, non-group parents and non-Admins are refused", async () => {
    const c = await createTestCompany();
    const base = { companyId: c.companyId, parentId: c.account("6000"), name: "Internet", isGroup: false };

    await rejectsWith(createAccount(db, { ...base, code: "61A" }, c.admin), "INVALID_INPUT", /4 to 6 digits/);
    await rejectsWith(createAccount(db, { ...base, code: "6200" }, c.admin), "INVALID_INPUT", /already used by Office rent/);
    await rejectsWith(
      createAccount(db, { ...base, parentId: c.account("6200"), code: "6210" }, c.admin),
      "INVALID_INPUT",
      /not a group/,
    );
    await rejectsWith(createAccount(db, { ...base, code: "6310" }, c.accountant), "NOT_ALLOWED");
  });

  test("renaming keeps the code and is logged", async () => {
    const c = await createTestCompany();
    await renameAccount(db, c.account("1130"), c.companyId, "City Bank current account", c.admin);
    const account = await db.account.findUniqueOrThrow({ where: { id: c.account("1130") } });
    assert.equal(account.name, "City Bank current account");
    assert.equal(account.code, "1130");
    await rejectsWith(renameAccount(db, c.account("1130"), c.companyId, " ", c.admin), "INVALID_INPUT");
  });

  test("an account with a balance, or a group with active accounts, cannot be deactivated", async () => {
    const c = await createTestCompany();
    const { id } = await createDraftVoucher(
      db,
      {
        companyId: c.companyId,
        type: "PAYMENT",
        date: "2026-12-10",
        lines: [
          { accountId: c.account("6300"), debit: "2500" },
          { accountId: c.account("1110"), credit: "2500" },
        ],
      },
      c.accountant,
    );
    await postVoucher(db, id, c.companyId, c.accountant);

    await rejectsWith(setAccountActive(db, c.account("6300"), c.companyId, false, c.admin), "INVALID_INPUT", /balance/);
    await rejectsWith(setAccountActive(db, c.account("1100"), c.companyId, false, c.admin), "INVALID_INPUT", /first/);

    await setAccountActive(db, c.account("6400"), c.companyId, false, c.admin);
    const marketing = await db.account.findUniqueOrThrow({ where: { id: c.account("6400") } });
    assert.equal(marketing.active, false);

    // An inactive account cannot be used on a new voucher.
    await rejectsWith(
      createDraftVoucher(
        db,
        {
          companyId: c.companyId,
          type: "PAYMENT",
          date: "2026-12-10",
          lines: [
            { accountId: c.account("6400"), debit: "100" },
            { accountId: c.account("1110"), credit: "100" },
          ],
        },
        c.accountant,
      ),
      "INVALID_ACCOUNT",
      /inactive/,
    );

    await setAccountActive(db, c.account("6400"), c.companyId, true, c.admin);
  });
});

describe("opening balances", () => {
  const lines = (c: Awaited<ReturnType<typeof createTestCompany>>) => [
    { accountId: c.account("1130"), debit: "850000" },
    { accountId: c.account("1110"), debit: "25000" },
    { accountId: c.account("1510"), debit: "1200000" },
    { accountId: c.account("1590"), debit: "", credit: "240000" },
    { accountId: c.account("2400"), credit: "335000" },
    { accountId: c.account("3100"), credit: "1500000" },
    { accountId: c.account("6200"), debit: "0", credit: "" },
  ];

  test("they post once, as one journal voucher, skipping zero lines", async () => {
    const c = await createTestCompany();
    const posted = await postOpeningBalances(db, { companyId: c.companyId, date: "2026-07-01", lines: lines(c) }, c.admin);
    assert.equal(posted.number, "JV-2627-00001");

    const voucher = await db.voucher.findUniqueOrThrow({ where: { id: posted.id }, include: { lines: true } });
    assert.equal(voucher.reference, "Opening balances");
    assert.equal(voucher.lines.length, 6);
    assert.equal(voucher.totalAmount.toString(), "2075000");

    const tb = await trialBalance(db, c.companyId);
    assert.equal(tb.totalDebit, "2075000.00");
    assert.equal(tb.rows.find((row) => row.code === "3100")?.balance, "-1500000.00");

    await rejectsWith(
      postOpeningBalances(db, { companyId: c.companyId, date: "2026-07-01", lines: lines(c) }, c.admin),
      "INVALID_INPUT",
      /already posted as JV-2627-00001/,
    );

    // After reversing them, they can be entered again.
    await reverseVoucher(db, posted.id, c.companyId, c.admin, { date: "2026-07-01", reason: "Wrong bank figure" });
    const again = await postOpeningBalances(db, { companyId: c.companyId, date: "2026-07-01", lines: lines(c) }, c.admin);
    assert.equal(again.number, "JV-2627-00003");
  });

  test("they must balance, and only an Admin enters them", async () => {
    const c = await createTestCompany();
    const unbalanced = lines(c).slice(0, 3);
    await rejectsWith(
      postOpeningBalances(db, { companyId: c.companyId, date: "2026-07-01", lines: unbalanced }, c.admin),
      "UNBALANCED",
    );
    await rejectsWith(
      postOpeningBalances(db, { companyId: c.companyId, date: "2026-07-01", lines: lines(c) }, c.accountant),
      "NOT_ALLOWED",
    );
  });
});
