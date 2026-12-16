/**
 * Spreadsheet imports for go-live (PRD Weeks 11–12): what each import's columns are, and reading
 * a CSV into rows by its headers. Headers match loosely ("Customer name", "customer", "NAME").
 */
import { splitCsv } from "./bank-csv.ts";

export type Column = { key: string; header: string; required?: boolean; aliases?: string[]; example: string };

export const IMPORTS = {
  customers: {
    label: "Customers",
    columns: [
      { key: "name", header: "Name", required: true, aliases: ["customer", "customer name"], example: "Meghna Dyeing Ltd" },
      { key: "type", header: "Type", aliases: ["customer type"], example: "Industrial" },
      { key: "code", header: "Code", example: "C-014" },
      { key: "bin", header: "BIN", example: "000111222-0101" },
      { key: "tin", header: "TIN", example: "123456789012" },
      { key: "phone", header: "Phone", aliases: ["mobile"], example: "01711-000000" },
      { key: "email", header: "Email", example: "accounts@meghna.example" },
      { key: "address", header: "Address", example: "Narayanganj" },
      { key: "contactPerson", header: "Contact person", aliases: ["contact"], example: "Mr Karim" },
      { key: "creditLimit", header: "Credit limit", example: "500000" },
      { key: "withholdsVat", header: "Deducts VAT at source", aliases: ["vds", "withholds vat"], example: "Yes" },
      { key: "withholdsIncomeTax", header: "Deducts income tax at source", aliases: ["ait", "withholds income tax"], example: "Yes" },
    ],
  },
  suppliers: {
    label: "Suppliers",
    columns: [
      { key: "name", header: "Name", required: true, aliases: ["supplier", "supplier name"], example: "Dhaka Cable Co" },
      { key: "foreign", header: "Foreign", aliases: ["is foreign", "overseas"], example: "No" },
      { key: "currency", header: "Currency", example: "BDT" },
      { key: "code", header: "Code", example: "S-021" },
      { key: "bin", header: "BIN", example: "002345678-0102" },
      { key: "tin", header: "TIN", example: "" },
      { key: "phone", header: "Phone", aliases: ["mobile"], example: "01811-000000" },
      { key: "email", header: "Email", example: "" },
      { key: "address", header: "Address", example: "Nawabpur, Dhaka" },
      { key: "contactPerson", header: "Contact person", aliases: ["contact"], example: "" },
      { key: "bankDetails", header: "Bank details", aliases: ["bank"], example: "" },
      { key: "vdsRateCode", header: "VDS rate code", aliases: ["vds code", "vds"], example: "VDS-S004" },
      { key: "tdsRateCode", header: "TDS rate code", aliases: ["tds code", "tds"], example: "" },
    ],
  },
  employees: {
    label: "Employees",
    columns: [
      { key: "name", header: "Name", required: true, aliases: ["employee", "employee name"], example: "Sumon Mia" },
      { key: "phone", header: "Phone", aliases: ["mobile"], example: "01911-000000" },
    ],
  },
  "opening-invoices": {
    label: "Unpaid customer invoices at go-live",
    columns: [
      { key: "customer", header: "Customer", required: true, aliases: ["customer name", "party"], example: "Meghna Dyeing Ltd" },
      { key: "number", header: "Invoice no", required: true, aliases: ["invoice number", "invoice", "number", "bill no"], example: "INV-0912" },
      { key: "date", header: "Date", required: true, aliases: ["invoice date"], example: "20/05/2026" },
      { key: "dueDate", header: "Due date", aliases: ["due"], example: "19/06/2026" },
      { key: "amount", header: "Still owed", aliases: ["owed", "balance", "due amount", "amount"], example: "230000" },
      { key: "retention", header: "Retention held", aliases: ["retention"], example: "50000" },
      { key: "project", header: "Project code", aliases: ["project"], example: "PRJ-1" },
    ],
  },
  "opening-bills": {
    label: "Unpaid supplier bills at go-live",
    columns: [
      { key: "supplier", header: "Supplier", required: true, aliases: ["supplier name", "party"], example: "Dhaka Cable Co" },
      { key: "number", header: "Supplier's invoice no", required: true, aliases: ["invoice no", "invoice number", "bill no", "number"], example: "DCC-77" },
      { key: "date", header: "Date", required: true, aliases: ["bill date", "invoice date"], example: "10/06/2026" },
      { key: "dueDate", header: "Due date", aliases: ["due"], example: "" },
      { key: "amount", header: "Still owed (BDT)", aliases: ["still owed", "owed", "balance", "amount"], example: "115000" },
      { key: "foreignAmount", header: "Still owed (foreign currency)", aliases: ["foreign amount"], example: "" },
      { key: "fxRate", header: "Booked rate", aliases: ["rate", "exchange rate", "fx rate"], example: "" },
      { key: "project", header: "Project code", aliases: ["project"], example: "" },
    ],
  },
} as const satisfies Record<string, { label: string; columns: readonly Column[] }>;

export type ImportKind = keyof typeof IMPORTS;
export const IMPORT_KINDS = Object.keys(IMPORTS) as ImportKind[];

export function isImportKind(value: string): value is ImportKind {
  return value in IMPORTS;
}

const normal = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Header row and one example row, for the template download. */
export function templateRows(kind: ImportKind): string[][] {
  const columns: readonly Column[] = IMPORTS[kind].columns;
  return [columns.map((c) => c.header), columns.map((c) => c.example)];
}

export type ImportRow = { line: number; values: Record<string, string> };

/**
 * Reads the CSV by its header row. Returns the rows (blank ones skipped, with their line number
 * in the file) and any required column that has no header.
 */
export function readTable(kind: ImportKind, text: string): { rows: ImportRow[]; missing: string[]; unknown: string[] } {
  return readColumns(IMPORTS[kind].columns, text);
}

/** Reads a CSV against any set of columns; see readTable. */
export function readColumns(columns: readonly Column[], text: string): { rows: ImportRow[]; missing: string[]; unknown: string[] } {
  const table = splitCsv(text.replace(/^\uFEFF/, ""), { keepBlank: true });
  const header = table[0] ?? [];
  const index = new Map<string, number>();
  const unknown: string[] = [];
  header.forEach((cell, i) => {
    const name = normal(cell);
    if (!name) return;
    const column = columns.find((c) => normal(c.header) === name || (c.aliases ?? []).some((a) => normal(a) === name));
    if (column && !index.has(column.key)) index.set(column.key, i);
    else if (!column) unknown.push(cell.trim());
  });
  const missing = columns.filter((c) => c.required && !index.has(c.key)).map((c) => c.header);
  const rows: ImportRow[] = [];
  table.slice(1).forEach((cells, i) => {
    if (cells.every((cell) => cell.trim() === "")) return;
    const values: Record<string, string> = {};
    for (const column of columns) {
      const at = index.get(column.key);
      values[column.key] = at === undefined ? "" : (cells[at] ?? "").trim();
    }
    rows.push({ line: i + 2, values });
  });
  return { rows, missing, unknown };
}

/** "Yes", "y", "true", "1" → true; "No", "", "false", "0" → false; anything else null. */
export function readYesNo(value: string): boolean | null {
  const text = value.trim().toLowerCase();
  if (["yes", "y", "true", "1", "হ্যাঁ"].includes(text)) return true;
  if (["no", "n", "false", "0", "", "না"].includes(text)) return false;
  return null;
}
