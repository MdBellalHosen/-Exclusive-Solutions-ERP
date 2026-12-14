/**
 * Credit note arithmetic (Mushak 6.7), in integer paisa like the invoice it credits.
 *
 * A credit line reduces one invoice line: by a quantity returned, by a value, or both.
 * VAT is credited at the invoice line's rate. Crediting what is left of a line in full
 * credits exactly the VAT left on it, so a line never ends up a paisa over or under.
 */
import { divRound, toScaled } from "./invoice-math.ts";
import { fromPaisa, toPaisa, type AmountInput } from "./money.ts";

export type CreditableLine = {
  /** The invoice line: quantity, value before VAT, VAT, and VAT rate in percent. */
  quantity: AmountInput;
  net: AmountInput;
  vat: AmountInput;
  vatRate: AmountInput | null;
  /** Already credited on posted credit notes. */
  creditedQuantity: AmountInput;
  creditedNet: AmountInput;
  creditedVat: AmountInput;
};

export type CreditRequest = {
  /** Quantity returned; leave empty for a price reduction. */
  quantity?: AmountInput | null;
  /** Value credited before VAT; worked out from the quantity when left empty. */
  amount?: AmountInput | null;
};

export type CreditLineAmounts = { quantity: string | null; amount: string; vat: string; total: string };

const empty = (value: AmountInput | null | undefined) =>
  value === null || value === undefined || String(value).trim() === "";

function formatQuantity(thousandths: bigint): string {
  return `${thousandths / 1000n}.${(thousandths % 1000n).toString().padStart(3, "0")}`;
}

/** Works out one credit line. Throws RangeError with a message for the person entering it. */
export function creditLine(line: CreditableLine, request: CreditRequest): CreditLineAmounts {
  const originalQuantity = toScaled(line.quantity, 3, "Quantity");
  const quantityLeft = originalQuantity - toScaled(line.creditedQuantity, 3, "Quantity");
  const netLeft = toPaisa(line.net) - toPaisa(line.creditedNet);
  const vatLeft = toPaisa(line.vat) - toPaisa(line.creditedVat);
  if (netLeft <= 0n) throw new RangeError("This line has already been credited in full.");

  let quantity: bigint | null = null;
  if (!empty(request.quantity)) {
    quantity = toScaled(request.quantity as AmountInput, 3, "Quantity returned");
    if (quantity <= 0n) throw new RangeError("The quantity returned must be more than zero.");
    if (quantity > quantityLeft) {
      throw new RangeError(`Only ${formatQuantity(quantityLeft > 0n ? quantityLeft : 0n)} can still be returned.`);
    }
  }

  let amount: bigint;
  if (!empty(request.amount)) {
    try {
      amount = toPaisa(request.amount as AmountInput);
    } catch {
      throw new RangeError("The value credited is not a valid amount.");
    }
  } else if (quantity !== null) {
    amount = quantity === quantityLeft ? netLeft : divRound(toPaisa(line.net) * quantity, originalQuantity);
  } else {
    throw new RangeError("Enter the quantity returned or the value credited.");
  }
  if (amount <= 0n) throw new RangeError("The value credited must be more than zero.");
  if (amount > netLeft) throw new RangeError(`Only ${fromPaisa(netLeft)} of this line can still be credited.`);

  const rate = toScaled(empty(line.vatRate) ? "0" : (line.vatRate as AmountInput), 4, "VAT rate");
  let vat = amount === netLeft ? vatLeft : divRound(amount * rate, 1_000_000n);
  if (vat > vatLeft) vat = vatLeft;
  if (vat < 0n) vat = 0n;

  return {
    quantity: quantity === null ? null : formatQuantity(quantity),
    amount: fromPaisa(amount),
    vat: fromPaisa(vat),
    total: fromPaisa(amount + vat),
  };
}

/**
 * Splits a credit between what the customer still owes on the invoice, the retention still
 * held, and (for anything already paid) a credit balance the customer can use or be refunded.
 */
export function splitCredit(total: AmountInput, receivableOpen: AmountInput, retentionOpen: AmountInput) {
  const credit = toPaisa(total);
  const open = toPaisa(receivableOpen) > 0n ? toPaisa(receivableOpen) : 0n;
  const held = toPaisa(retentionOpen) > 0n ? toPaisa(retentionOpen) : 0n;
  const receivable = credit < open ? credit : open;
  const rest = credit - receivable;
  const retention = rest < held ? rest : held;
  return {
    receivable: fromPaisa(receivable),
    retention: fromPaisa(retention),
    customerCredit: fromPaisa(rest - retention),
  };
}
