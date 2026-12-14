/**
 * Refunds to customers (PRD AR-7): money paid back out of a credit balance, such as a
 * credit note on an invoice that was already paid, or an advance not used.
 *
 * A refund is a draft payment voucher, so the usual rules apply when it is posted:
 * payments above the approval limit need an Admin.
 *   Dr 2110 Customer advances   customer
 *   Cr Cash / bank / wallet
 */
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { LedgerError } from "../ledger/errors.ts";
import { systemAccounts } from "../ledger/system-accounts.ts";
import type { Actor, Db } from "../ledger/types.ts";
import { createDraftVoucher } from "../ledger/vouchers.ts";
import { customerBalances } from "./receivables.ts";

export type RefundInput = {
  companyId: string;
  customerId: string;
  date: string;
  /** The cash, bank or wallet account the money is paid from. */
  paidFromAccountId: string;
  amount: string;
  reference?: string | null;
};

export async function draftCustomerRefund(db: Db, input: RefundInput, actor: Actor): Promise<{ id: string }> {
  const customer = await db.party.findFirst({
    where: { id: input.customerId, companyId: input.companyId, isCustomer: true },
  });
  if (!customer) throw new LedgerError("INVALID_INPUT", "Choose the customer.");

  let amount: bigint;
  try {
    amount = toPaisa(input.amount.trim() || "0");
  } catch {
    throw new LedgerError("INVALID_INPUT", "Enter the refund as an amount.");
  }
  if (amount <= 0n) throw new LedgerError("INVALID_INPUT", "Enter the amount to refund.");
  const available = toPaisa((await customerBalances(db, input.companyId, customer.id)).advances);
  if (amount > available) {
    throw new LedgerError(
      "INVALID_INPUT",
      `${customer.name} has a credit of only ${fromPaisa(available > 0n ? available : 0n)} to refund.`,
    );
  }

  const paidFrom = await db.account.findFirst({ where: { id: input.paidFromAccountId, companyId: input.companyId } });
  if (!paidFrom || !(paidFrom.isCash || paidFrom.isBank || paidFrom.isMobileWallet)) {
    throw new LedgerError("INVALID_INPUT", "Choose the cash, bank or wallet account the refund is paid from.");
  }
  const accounts = await systemAccounts(db, input.companyId, ["customerAdvances"], "refunds");

  return createDraftVoucher(
    db,
    {
      companyId: input.companyId,
      type: "PAYMENT",
      date: input.date,
      narration: `Refund to ${customer.name}`,
      reference: input.reference,
      lines: [
        { accountId: accounts.customerAdvances, debit: fromPaisa(amount), partyId: customer.id, narration: "Refund of credit" },
        { accountId: paidFrom.id, credit: fromPaisa(amount), partyId: customer.id },
      ],
    },
    actor,
  );
}
