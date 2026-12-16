import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  deleteUnusedAccount,
  deleteUnusedParty,
  reopenPostedBill,
  reopenPostedInvoice,
  reopenPostedVoucher,
} from "../../src/modules/admin/full-control.ts";
import { createAccount } from "../../src/modules/ledger/accounts.ts";
import { trialBalance } from "../../src/modules/ledger/balances.ts";
import { LedgerError, type LedgerErrorCode } from "../../src/modules/ledger/errors.ts";
import { createDraftVoucher, postVoucher } from "../../src/modules/ledger/vouchers.ts";
import { createCustomer } from "../../src/modules/parties/customers.ts";
import { createSupplier } from "../../src/modules/parties/suppliers.ts";
import { createDraftBill, postBill } from "../../src/modules/purchases/bills.ts";
import { createDraftInvoice, postInvoice } from "../../src/modules/sales/invoices.ts";
import { createTestCompany, db, TODAY } from "./helpers.ts";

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

/** What an account's ledger entries add up to: debits less credits, in paisa-exact strings. */
async function net(companyId: string, accountId: string): Promise<string> {
  const sum = await db.ledgerEntry.aggregate({ where: { companyId, accountId }, _sum: { debit: true, credit: true } });
  const debit = Number(sum._sum.debit?.toString() ?? "0");
  const credit = Number(sum._sum.credit?.toString() ?? "0");
  return (debit - credit).toFixed(2);
}

const correction = { date: TODAY, reason: "Wrong amount entered" };

describe("Admin edits a posted document the safe way", () => {
  test("a posted voucher is reversed and a draft copy opens; only an Admin may do it", async () => {
    const c = await createTestCompany();
    const { id } = await createDraftVoucher(
      db,
      {
        companyId: c.companyId,
        type: "PAYMENT",
        date: "2026-12-10",
        narration: "Office rent December",
        lines: [
          { accountId: c.account("6200"), debit: "30000" },
          { accountId: c.account("1110"), credit: "30000" },
        ],
      },
      c.accountant,
    );
    await postVoucher(db, id, c.companyId, c.accountant);

    await rejectsWith(reopenPostedVoucher(db, id, c.companyId, c.accountant, correction), "NOT_ALLOWED");
    await rejectsWith(reopenPostedVoucher(db, id, c.companyId, c.admin, { date: TODAY, reason: " " }), "INVALID_INPUT");

    const { draftId, reversalNumber } = await reopenPostedVoucher(db, id, c.companyId, c.admin, correction);
    assert.match(reversalNumber, /^JV-/);
    assert.equal(await net(c.companyId, c.account("6200")), "0.00");
    assert.equal(await net(c.companyId, c.account("1110")), "0.00");

    const draft = await db.voucher.findUniqueOrThrow({ where: { id: draftId }, include: { lines: { orderBy: { lineNo: "asc" } } } });
    assert.equal(draft.status, "DRAFT");
    assert.equal(draft.type, "PAYMENT");
    assert.equal(draft.narration, "Office rent December");
    assert.deepEqual(
      draft.lines.map((line) => [line.accountId, line.debit.toString(), line.credit.toString()]),
      [
        [c.account("6200"), "30000", "0"],
        [c.account("1110"), "0", "30000"],
      ],
    );
    const original = await db.voucher.findUniqueOrThrow({ where: { id }, include: { reversedBy: true } });
    assert.equal(original.status, "POSTED", "the original stays in the books");
    assert.ok(original.reversedBy);

    await rejectsWith(reopenPostedVoucher(db, id, c.companyId, c.admin, correction), "ALREADY_REVERSED");
  });

  test("a posted invoice gets a full credit note and a draft copy; the customer owes nothing for it", async () => {
    const c = await createTestCompany();
    await db.company.update({ where: { id: c.companyId }, data: { bin: "004567891-0101" } });
    const { id: customerId } = await createCustomer(db, { companyId: c.companyId, name: "Meghna Cold Storage", customerType: "INDUSTRIAL" }, c.accountant);
    const vat = await db.taxRate.findFirstOrThrow({ where: { companyId: c.companyId, code: "VAT-STD" } });
    const { id: invoiceId } = await createDraftInvoice(
      db,
      {
        companyId: c.companyId,
        customerId,
        date: "2026-11-20",
        retentionPercent: "5",
        lines: [
          { description: "550 W mono panel", quantity: "40", unit: "pcs", unitPrice: "18500", discount: "20000", vatRateId: vat.id, incomeAccountId: c.account("4300") },
          { description: "Installation", quantity: "1", unitPrice: "100000", vatRateId: vat.id, incomeAccountId: c.account("4100") },
        ],
      },
      c.accountant,
    );
    await postInvoice(db, invoiceId, c.companyId, c.accountant);
    assert.notEqual(await net(c.companyId, c.account("1210")), "0.00");

    await rejectsWith(reopenPostedInvoice(db, invoiceId, c.companyId, c.accountant, correction), "NOT_ALLOWED");
    const { draftId, creditNoteNumber } = await reopenPostedInvoice(db, invoiceId, c.companyId, c.admin, correction);
    assert.match(creditNoteNumber ?? "", /^CN-/);

    for (const code of ["1210", "1220", "2210", "4100", "4300"]) {
      assert.equal(await net(c.companyId, c.account(code)), "0.00", `account ${code} is back to zero`);
    }
    const draft = await db.invoice.findUniqueOrThrow({ where: { id: draftId }, include: { lines: { orderBy: { lineNo: "asc" } } } });
    const original = await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    assert.equal(draft.status, "DRAFT");
    assert.equal(draft.customerId, customerId);
    assert.equal(draft.total.toString(), original.total.toString());
    assert.equal(draft.retentionAmount.toString(), original.retentionAmount.toString());
    assert.deepEqual(draft.lines.map((line) => line.description), ["550 W mono panel", "Installation"]);
    assert.equal(original.status, "POSTED", "the original keeps its Mushak number");

    const tb = await trialBalance(db, c.companyId, { asOf: TODAY });
    assert.equal(tb.totalDebit, tb.totalCredit);
  });

  test("a posted Taka bill gets a full debit note and a draft copy", async () => {
    const c = await createTestCompany();
    const { id: supplierId } = await createSupplier(db, { companyId: c.companyId, name: "Solar Traders BD", bin: "004321987-0101" }, c.accountant);
    const vat = await db.taxRate.findFirstOrThrow({ where: { companyId: c.companyId, code: "VAT-STD" } });
    const { id: billId } = await createDraftBill(
      db,
      {
        companyId: c.companyId,
        supplierId,
        supplierInvoiceNo: "M63-9001",
        date: "2026-12-01",
        lines: [
          { description: "550 W panels", quantity: "40", unitPrice: "18000", vatRateId: vat.id, accountId: c.account("5100") },
          { description: "DC cable", quantity: "1", unitPrice: "50000", accountId: c.account("5100") },
        ],
      },
      c.accountant,
    );
    await postBill(db, billId, c.companyId, c.accountant);

    const { draftId, debitNoteNumber } = await reopenPostedBill(db, billId, c.companyId, c.admin, correction);
    assert.match(debitNoteNumber ?? "", /^DN-/);
    for (const code of ["2100", "1410", "5100"]) {
      assert.equal(await net(c.companyId, c.account(code)), "0.00", `account ${code} is back to zero`);
    }
    const draft = await db.bill.findUniqueOrThrow({ where: { id: draftId }, include: { lines: true } });
    assert.equal(draft.status, "DRAFT");
    assert.equal(draft.supplierInvoiceNo, "M63-9001");
    assert.equal(draft.lines.length, 2);
  });
});

describe("Admin deletes records that were never used", () => {
  test("an unused customer or supplier is deleted; a used one must be deactivated", async () => {
    const c = await createTestCompany();
    const { id: unused } = await createSupplier(db, { companyId: c.companyId, name: "Typo Traders" }, c.accountant);
    await rejectsWith(deleteUnusedParty(db, unused, c.companyId, c.accountant), "NOT_ALLOWED");
    await deleteUnusedParty(db, unused, c.companyId, c.admin);
    assert.equal(await db.party.count({ where: { id: unused } }), 0);
    const audit = await db.auditLog.findFirst({ where: { entityId: unused, action: "DELETE" } });
    assert.ok(audit, "the delete is in the audit trail");

    const { id: used } = await createSupplier(db, { companyId: c.companyId, name: "Solar Traders BD" }, c.accountant);
    await createDraftBill(
      db,
      { companyId: c.companyId, supplierId: used, date: "2026-12-01", lines: [{ description: "Cable", quantity: "1", unitPrice: "500", accountId: c.account("5100") }] },
      c.accountant,
    );
    await rejectsWith(deleteUnusedParty(db, used, c.companyId, c.admin), "INVALID_STATUS", /Deactivate it instead/);
    assert.equal(await db.party.count({ where: { id: used } }), 1);
  });

  test("a customer named on a posted voucher line is kept, and its voucher keeps the link", async () => {
    const c = await createTestCompany();
    const { id: customerId } = await createCustomer(db, { companyId: c.companyId, name: "Rooftop Owner", customerType: "RESIDENTIAL" }, c.accountant);
    const { id: voucherId } = await createDraftVoucher(
      db,
      {
        companyId: c.companyId,
        type: "RECEIPT",
        date: "2026-12-10",
        lines: [
          { accountId: c.account("1110"), debit: "1000" },
          { accountId: c.account("1210"), credit: "1000", partyId: customerId },
        ],
      },
      c.accountant,
    );
    await postVoucher(db, voucherId, c.companyId, c.accountant);
    await rejectsWith(deleteUnusedParty(db, customerId, c.companyId, c.admin), "INVALID_STATUS", /Deactivate it instead/);
    assert.equal(await db.party.count({ where: { id: customerId } }), 1);
    assert.equal(await db.voucherLine.count({ where: { voucherId, partyId: customerId } }), 1);
  });

  test("an unused account is deleted; system, parent and posted-to accounts are kept", async () => {
    const c = await createTestCompany();
    const { id } = await createAccount(
      db,
      { companyId: c.companyId, parentId: c.account("6000"), code: "6350", name: "Internet", isGroup: false },
      c.admin,
    );
    await deleteUnusedAccount(db, id, c.companyId, c.admin);
    assert.equal(await db.account.count({ where: { id } }), 0);

    await rejectsWith(deleteUnusedAccount(db, c.account("1210"), c.companyId, c.admin), "INVALID_INPUT", /used automatically/);
    await rejectsWith(deleteUnusedAccount(db, c.account("6000"), c.companyId, c.admin), "INVALID_INPUT", /accounts under it/);

    const { id: voucherId } = await createDraftVoucher(
      db,
      {
        companyId: c.companyId,
        type: "PAYMENT",
        date: "2026-12-10",
        lines: [
          { accountId: c.account("6200"), debit: "100" },
          { accountId: c.account("1110"), credit: "100" },
        ],
      },
      c.accountant,
    );
    await postVoucher(db, voucherId, c.companyId, c.accountant);
    await rejectsWith(deleteUnusedAccount(db, c.account("6200"), c.companyId, c.admin), "INVALID_STATUS", /Deactivate it instead/);
  });
});
