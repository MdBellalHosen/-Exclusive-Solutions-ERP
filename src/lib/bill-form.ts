/** Reads the bill form's JSON payload safely on the server; the bills service does the real checks. */

export const MAX_BILL_FORM_LINES = 100;

export type BillFormLine = {
  description: string;
  quantity: string;
  unitPrice: string;
  vatRateId: string;
  accountId: string;
  projectId: string;
  /** Landed-cost bills only. */
  costType: string;
};

export type BillFormValues = {
  supplierId: string;
  supplierInvoiceNo: string;
  projectId: string;
  date: string;
  dueDate: string;
  fxRate: string;
  importBillId: string;
  notes: string;
  lines: BillFormLine[];
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function parseBillPayload(raw: unknown): { ok: true; value: BillFormValues } | { ok: false; error: string } {
  if (typeof raw !== "string" || raw === "") return { ok: false, error: "The form was empty. Reload and try again." };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: false, error: "The form could not be read. Reload and try again." };
  }
  if (typeof data !== "object" || data === null) return { ok: false, error: "The form could not be read." };
  const form = data as Record<string, unknown>;
  if (!Array.isArray(form.lines)) return { ok: false, error: "Add at least one line." };
  if (form.lines.length > MAX_BILL_FORM_LINES) return { ok: false, error: `A bill can have at most ${MAX_BILL_FORM_LINES} lines.` };

  const lines: BillFormLine[] = [];
  for (const item of form.lines) {
    if (typeof item !== "object" || item === null) continue;
    const line = item as Record<string, unknown>;
    const value = {
      description: text(line.description),
      quantity: text(line.quantity),
      unitPrice: text(line.unitPrice),
      vatRateId: text(line.vatRateId),
      accountId: text(line.accountId),
      projectId: text(line.projectId),
      costType: text(line.costType),
    };
    if (!value.description && !value.unitPrice) continue; // a blank row
    lines.push(value);
  }

  return {
    ok: true,
    value: {
      supplierId: text(form.supplierId),
      supplierInvoiceNo: text(form.supplierInvoiceNo),
      projectId: text(form.projectId),
      date: text(form.date),
      dueDate: text(form.dueDate),
      fxRate: text(form.fxRate),
      importBillId: text(form.importBillId),
      notes: text(form.notes),
      lines,
    },
  };
}
