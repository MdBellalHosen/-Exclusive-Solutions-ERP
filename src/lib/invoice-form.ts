/** Reads the invoice form's JSON payload safely on the server; the invoice service does the real checks. */

export const MAX_FORM_LINES = 100;

export type InvoiceFormLine = {
  description: string;
  unit: string;
  quantity: string;
  unitPrice: string;
  discount: string;
  vatRateId: string;
  incomeAccountId: string;
};

export type InvoiceFormValues = {
  customerId: string;
  projectId: string;
  date: string;
  dueDate: string;
  retentionPercent: string;
  notes: string;
  lines: InvoiceFormLine[];
};

export type ParsedInvoiceForm = { ok: true; value: InvoiceFormValues } | { ok: false; error: string };

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function parseInvoicePayload(raw: unknown): ParsedInvoiceForm {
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
  if (form.lines.length > MAX_FORM_LINES) return { ok: false, error: `An invoice can have at most ${MAX_FORM_LINES} lines.` };

  const lines: InvoiceFormLine[] = [];
  for (const item of form.lines) {
    if (typeof item !== "object" || item === null) continue;
    const line = item as Record<string, unknown>;
    const value = {
      description: text(line.description),
      unit: text(line.unit),
      quantity: text(line.quantity),
      unitPrice: text(line.unitPrice),
      discount: text(line.discount),
      vatRateId: text(line.vatRateId),
      incomeAccountId: text(line.incomeAccountId),
    };
    if (!value.description && !value.unitPrice && !value.quantity) continue; // a blank row
    lines.push(value);
  }

  return {
    ok: true,
    value: {
      customerId: text(form.customerId),
      projectId: text(form.projectId),
      date: text(form.date),
      dueDate: text(form.dueDate),
      retentionPercent: text(form.retentionPercent),
      notes: text(form.notes),
      lines,
    },
  };
}
