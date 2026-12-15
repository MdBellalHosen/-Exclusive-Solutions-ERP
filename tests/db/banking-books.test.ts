import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { addMoneyAccount, cashWarnings, listMoneyAccounts, moneyBook } from "../../src/modules/banking/books.ts";
import { LedgerError } from "../../src/modules/ledger/errors.ts";
import { createDraftVoucher, postVoucher } from "../../src/modules/ledger/vouchers.ts";
import { createCustomer } from "../../src/modules/parties/customers.ts";
import { createSupplier } from "../../src/modules/parties/suppliers.ts";
import { createDraftBill, postBill } from "../../src/modules/purchases/bills.ts";
import { paySupplier } from "../../src/modules/purchases/payments.ts";
import { createDraftInvoice, postInvoice } from "../../src/modules/sales/invoices.ts";
import { recordReceipt } from "../../src/modules/sales/receipts.ts";
import { createTestCompany, db } from "./helpers.ts";

after(async () => {
  await db.$disconnect();
});

async function voucherLines(voucherId: string) {
  const lines = await db.voucherLine.findMany({
    where: { voucherId },
    orderBy: { lineNo: "asc" },
    include: { account: { select: { code: true } } },
  });
  return lines.map((line) => [line.account.code, line.debit.toString(), line.credit.toString()]);
}

describe("cash and bank", () => {
  test("Admins add money accounts under 1100 with the next free code", async () => {
    const c = await createTestCompany();
    const added = await addMoneyAccount(db, { companyId: c.companyId, kind: "BANK", name: "City Bank 1503 (Gulshan)" }, c.admin);
    assert.equal(added.code, "1160");
    const rocket = await addMoneyAccount(db, { companyId: c.companyId, kind: "WALLET", name: "Rocket" }, c.admin);
    assert.equal(rocket.code, "1170");
    await assert.rejects(addMoneyAccount(db, { companyId: c.companyId, kind: "BANK", name: "X" }, c.accountant), LedgerError);

    const accounts = await listMoneyAccounts(db, c.companyId, "2026-12-31");
    assert.deepEqual(
      accounts.filter((a) => ["1160", "1170"].includes(a.code)).map((a) => [a.code, a.kind, a.balance]),
      [
        ["1160", "BANK", "0.00"],
        ["1170", "WALLET", "0.00"],
      ],
    );
  });

  test("bank and wallet charges are split out to 6600 on receipts and payments", async () => {
    const c = await createTestCompany();
    await db.company.update({ where: { id: c.companyId }, data: { bin: "004567891-0101" } });
    const { id: customerId } = await createCustomer(db, { companyId: c.companyId, name: "Home owner", customerType: "RESIDENTIAL" }, c.accountant);
    const { id: invoiceId } = await createDraftInvoice(
      db,
      { companyId: c.companyId, customerId, date: "2026-12-01", lines: [{ description: "Survey", quantity: "1", unitPrice: "10000", incomeAccountId: c.account("4500") }] },
      c.accountant,
    );
    await postInvoice(db, invoiceId, c.companyId, c.accountant);
    const receipt = await recordReceipt(
      db,
      { companyId: c.companyId, customerId, date: "2026-12-02", depositAccountId: c.account("1140"), amountReceived: "10000", charges: "25", allocations: [{ invoiceId, amount: "10000" }] },
      c.accountant,
    );
    assert.deepEqual(await voucherLines(receipt.voucherId), [
      ["1140", "9975", "0"],
      ["6600", "25", "0"],
      ["1210", "0", "10000"],
    ]);

    const { id: supplierId } = await createSupplier(db, { companyId: c.companyId, name: "Local Hardware" }, c.accountant);
    const { id: billId } = await createDraftBill(
      db,
      { companyId: c.companyId, supplierId, date: "2026-12-01", lines: [{ description: "Bolts", quantity: "1", unitPrice: "20000", accountId: c.account("5600") }] },
      c.accountant,
    );
    await postBill(db, billId, c.companyId, c.accountant);
    const payment = await paySupplier(
      db,
      { companyId: c.companyId, supplierId, date: "2026-12-03", paidFromAccountId: c.account("1130"), charges: "50", allocations: [{ billId, amount: "20000" }] },
      c.accountant,
    );
    assert.deepEqual(await voucherLines(payment.voucherId), [
      ["2100", "20000", "0"],
      ["6600", "50", "0"],
      ["1130", "0", "20050"],
    ]);
  });

  test("the cash book runs day by day and warns when cash goes below zero", async () => {
    const c = await createTestCompany();
    const cash = c.account("1110");
    const move = async (date: string, debit: string, credit: string, amount: string, post = true) => {
      const { id } = await createDraftVoucher(
        db,
        {
          companyId: c.companyId,
          type: debit === cash ? "RECEIPT" : "PAYMENT",
          date,
          narration: "Cash",
          lines: [
            { accountId: debit, debit: amount },
            { accountId: credit, credit: amount },
          ],
        },
        c.accountant,
      );
      if (post) await postVoucher(db, id, c.companyId, c.accountant);
      return id;
    };
    await move("2026-11-28", cash, c.account("4500"), "8000"); // before the period
    await move("2026-12-02", cash, c.account("4500"), "2000");
    await move("2026-12-02", c.account("6990"), cash, "1500");
    await move("2026-12-05", c.account("6990"), cash, "4000");

    const book = await moneyBook(db, c.companyId, cash, "2026-12-01", "2026-12-31");
    assert.ok(book);
    assert.equal(book.opening, "8000.00");
    assert.deepEqual(
      book.days.map((day) => [day.date, day.lines.map((l) => [l.received, l.paid, l.balance]), day.closing]),
      [
        ["2026-12-02", [["2000.00", "0.00", "10000.00"], ["0.00", "1500.00", "8500.00"]], "8500.00"],
        ["2026-12-05", [["0.00", "4000.00", "4500.00"]], "4500.00"],
      ],
    );
    assert.deepEqual([book.received, book.paid, book.closing, book.wentNegative], ["2000.00", "5500.00", "4500.00", null]);

    // A draft that would pay out more cash than there is gets a warning before it is posted.
    const draft = await move("2026-12-06", c.account("6990"), cash, "5000", false);
    assert.deepEqual(await cashWarnings(db, draft), [{ accountId: cash, account: "1110 Cash in hand", balance: "-500.00" }]);
    await postVoucher(db, draft, c.companyId, c.accountant);
    assert.equal((await cashWarnings(db, draft))[0].balance, "-500.00");
    const after = await moneyBook(db, c.companyId, cash, "2026-12-01", "2026-12-31");
    assert.deepEqual(after?.wentNegative, { date: "2026-12-06", balance: "-500.00" });
  });
});
