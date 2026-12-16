import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { recordCheque } from "../../src/modules/banking/cheques.ts";
import {
  autoMatch,
  bookBankLine,
  clearWithoutStatement,
  completeReconciliation,
  importStatement,
  matchLine,
  reconciliationView,
  unmatchLine,
} from "../../src/modules/banking/reconciliation.ts";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { createDraftVoucher, postVoucher } from "../../src/modules/ledger/vouchers.ts";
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
 * Books of the main bank account:
 *   30/11 opening 1,00,000 (before statements)   2/12 received 10,000 (RV)
 *   5/12 paid 30,000 by cheque 000123 (PV)       6/12 paid 12,000 (PV, not presented yet)
 *   31/12 received 8,000 (RV, not on the bank yet)
 */
async function setup() {
  const c = await createTestCompany();
  const bank = c.account("1130");
  const voucher = async (date: string, type: "RECEIPT" | "PAYMENT", amount: string, reference?: string) => {
    const other = type === "RECEIPT" ? c.account("4500") : c.account("5600");
    const { id } = await createDraftVoucher(
      db,
      {
        companyId: c.companyId,
        type,
        date,
        narration: `${type} ${amount}`,
        reference,
        lines: type === "RECEIPT" ? [{ accountId: bank, debit: amount }, { accountId: other, credit: amount }] : [{ accountId: other, debit: amount }, { accountId: bank, credit: amount }],
      },
      c.accountant,
    );
    await postVoucher(db, id, c.companyId, c.accountant);
    return id;
  };
  const opening = await voucher("2026-11-30", "RECEIPT", "100000");
  await voucher("2026-12-02", "RECEIPT", "10000");
  const chequePayment = await voucher("2026-12-05", "PAYMENT", "30000");
  await recordCheque(db, { companyId: c.companyId, direction: "ISSUED", chequeNo: "000123", bankName: "Main", chequeDate: "2026-12-05", amount: "30000", voucherId: chequePayment, bankAccountId: bank }, c.accountant);
  await voucher("2026-12-06", "PAYMENT", "12000");
  await voucher("2026-12-31", "RECEIPT", "8000");
  return { ...c, bank, opening };
}

const STATEMENT = [
  "Txn Date,Particulars,Cheque No,Withdrawal,Deposit,Balance",
  ",Opening balance,,,,\"1,00,000.00\"",
  '03/12/2026,BEFTN credit,,,"10,000.00","1,10,000.00"',
  "07/12/2026,Clearing cheque,000123,30000,,80000",
  "31/12/2026,Excise duty,,150,,79850",
].join("\n");

describe("bank reconciliation", () => {
  test("import, match automatically and by hand, book the bank charge, then complete", async () => {
    const c = await setup();
    const first = await importStatement(db, c.companyId, c.bank, STATEMENT, c.accountant);
    assert.deepEqual([first.imported, first.skipped], [3, 0]);
    assert.deepEqual((await importStatement(db, c.companyId, c.bank, STATEMENT, c.accountant)).imported, 0);

    assert.equal((await autoMatch(db, c.companyId, c.bank, c.accountant)).matched, 2);

    let view = await reconciliationView(db, c.companyId, c.bank, "2026-12-31");
    assert.equal(view.statementBalance, "79850.00");
    assert.equal(view.bookBalance, "76000.00");
    assert.deepEqual(view.unmatched.map((l) => [l.description, l.direction, l.amount]), [["Excise duty", "OUT", "150.00"]]);
    assert.deepEqual(view.inTransit.map((e) => e.amount), ["100000.00", "8000.00"]);
    assert.deepEqual(view.unpresented.map((e) => e.amount), ["12000.00"]);

    // The opening balance went through the bank before statements were imported.
    const openingEntry = view.inTransit[0];
    await clearWithoutStatement(db, c.companyId, openingEntry.id, c.accountant);

    // The bank's excise duty is not in the books: book it to bank charges, which matches it.
    const booked = await bookBankLine(db, c.companyId, view.unmatched[0].id, {}, c.accountant);
    assert.match(booked.number, /^PV-2627-/);

    view = await reconciliationView(db, c.companyId, c.bank, "2026-12-31");
    // 79,850 + 8,000 − 12,000 = 75,850 = books 76,000 − 150.
    assert.deepEqual([view.adjustedBank, view.bookBalance, view.difference, view.unmatched.length], ["75850.00", "75850.00", "0.00", 0]);

    await rejectsWith(completeReconciliation(db, c.companyId, c.bank, "2026-12-31", "79000", c.accountant), "INVALID_INPUT", /difference of -850.00/);
    await completeReconciliation(db, c.companyId, c.bank, "2026-12-31", "79850", c.accountant);
    const locked = await db.bankStatementLine.findFirstOrThrow({ where: { accountId: c.bank, description: "BEFTN credit" } });
    assert.ok(locked.reconciliationId);
    await rejectsWith(unmatchLine(db, c.companyId, locked.id, c.accountant), "INVALID_STATUS", /completed reconciliation/);
    assert.equal((await reconciliationView(db, c.companyId, c.bank, "2026-12-31")).history.length, 1);
  });

  test("manual matches must agree in amount and direction; each entry matches once", async () => {
    const c = await setup();
    await importStatement(db, c.companyId, c.bank, "Date,Description,Amount\n2026-12-20,Two lines same amount,-12000\n2026-12-21,Other,-12000\n", c.accountant);
    const view = await reconciliationView(db, c.companyId, c.bank, "2026-12-31");
    const [first, second] = view.unmatched;
    const payment = first.candidates[0];
    assert.equal(payment.amount, "12000.00");
    const deposit = view.inTransit.find((e) => e.amount === "10000.00")!;
    await rejectsWith(matchLine(db, c.companyId, first.id, deposit.id, c.accountant), "INVALID_INPUT", /do not agree/);
    await matchLine(db, c.companyId, first.id, payment.id, c.accountant);
    await rejectsWith(matchLine(db, c.companyId, second.id, payment.id, c.accountant), "INVALID_STATUS", /already matched/);
    await rejectsWith(matchLine(db, c.companyId, first.id, payment.id, c.assistant), "NOT_ALLOWED");
    await unmatchLine(db, c.companyId, first.id, c.accountant);
    await matchLine(db, c.companyId, second.id, payment.id, c.accountant);
  });

  test("unreadable files and non-bank accounts are refused", async () => {
    const c = await setup();
    await rejectsWith(importStatement(db, c.companyId, c.bank, "hello,world\n1,2", c.accountant), "INVALID_INPUT", /No heading row/);
    await rejectsWith(importStatement(db, c.companyId, c.account("1110"), STATEMENT, c.accountant), "INVALID_INPUT", /our bank accounts/);
  });
});
