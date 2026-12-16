/** Reads the receipt form's JSON payload on the server; the receipts service does the real checks. */

export type ReceiptFormAllocation = {
  invoiceId: string;
  amount: string;
  /** Retention collected on the invoice. */
  retention: string;
  vds: string;
  ait: string;
  certificateNo: string;
};

export type ReceiptFormValues = {
  customerId: string;
  date: string;
  depositAccountId: string;
  amountReceived: string;
  /** Bank or wallet charge taken out of the money received. */
  charges: string;
  /** A cheque, when the customer paid by cheque. */
  chequeNo: string;
  chequeBank: string;
  chequeDate: string;
  reference: string;
  narration: string;
  allocations: ReceiptFormAllocation[];
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function parseReceiptPayload(raw: unknown): { ok: true; value: ReceiptFormValues } | { ok: false; error: string } {
  if (typeof raw !== "string" || raw === "") return { ok: false, error: "The form was empty. Reload and try again." };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, error: "The form could not be read. Reload and try again." };
  }
  if (typeof data !== "object" || data === null) return { ok: false, error: "The form could not be read." };
  const form = data as Record<string, unknown>;
  const rows = Array.isArray(form.allocations) ? form.allocations : [];
  if (rows.length > 200) return { ok: false, error: "Too many invoices in one receipt." };

  const allocations: ReceiptFormAllocation[] = [];
  for (const item of rows) {
    if (typeof item !== "object" || item === null) continue;
    const row = item as Record<string, unknown>;
    const allocation = {
      invoiceId: text(row.invoiceId),
      amount: text(row.amount),
      retention: text(row.retention),
      vds: text(row.vds),
      ait: text(row.ait),
      certificateNo: text(row.certificateNo),
    };
    // Rows left empty are invoices this receipt does not touch.
    if (!allocation.invoiceId || (!allocation.amount && !allocation.retention && !allocation.vds && !allocation.ait)) continue;
    allocations.push(allocation);
  }

  return {
    ok: true,
    value: {
      customerId: text(form.customerId),
      date: text(form.date),
      depositAccountId: text(form.depositAccountId),
      amountReceived: text(form.amountReceived),
      charges: text(form.charges),
      chequeNo: text(form.chequeNo),
      chequeBank: text(form.chequeBank),
      chequeDate: text(form.chequeDate),
      reference: text(form.reference),
      narration: text(form.narration),
      allocations,
    },
  };
}
