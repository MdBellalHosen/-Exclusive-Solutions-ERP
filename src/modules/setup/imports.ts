/**
 * Go-live imports from a spreadsheet saved as CSV (PRD Weeks 11–12): customers, suppliers,
 * employees, and the unpaid invoices and bills brought over from the old books.
 *
 * "Check" reads every row and reports problems without saving anything. "Import" saves the rows that
 * pass, one by one, and skips rows already in the system (a customer with the same name, an old invoice
 * already brought forward), so the same file can be imported again after fixing the rows that failed.
 */
import { parseStatementDate } from "../../lib/bank-csv.ts";
import { IMPORTS, readTable, readYesNo, type ImportKind, type ImportRow } from "../../lib/import-templates.ts";
import { can } from "../../lib/permissions.ts";
import { createEmployee } from "../expenses/employees.ts";
import { isLedgerError, LedgerError } from "../ledger/errors.ts";
import type { Actor, Db } from "../ledger/types.ts";
import { createCustomer } from "../parties/customers.ts";
import { createSupplier } from "../parties/suppliers.ts";
import { recordOpeningBill, recordOpeningInvoice } from "./opening-documents.ts";

export const MAX_IMPORT_ROWS = 2000;

export type RowResult = { line: number; label: string; outcome: "ready" | "imported" | "skipped" | "error"; message: string };

const CUSTOMER_TYPES: Record<string, string> = {
  residential: "RESIDENTIAL",
  home: "RESIDENTIAL",
  commercial: "COMMERCIAL",
  industrial: "INDUSTRIAL",
  factory: "INDUSTRIAL",
  government: "GOVERNMENT",
  utility: "GOVERNMENT",
};

const key = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ");
const money = (text: string) => text.replace(/[,\s৳]/g, "").replace(/^Tk\.?/i, "");

type Lookups = {
  customers: Map<string, string>;
  suppliers: Map<string, string>;
  employees: Map<string, string>;
  projects: Map<string, string>;
  invoiceNumbers: Set<string>;
  billNumbers: Set<string>;
};

async function lookups(db: Db, companyId: string): Promise<Lookups> {
  const [parties, projects, invoices, bills] = await Promise.all([
    db.party.findMany({ where: { companyId }, select: { id: true, name: true, isCustomer: true, isSupplier: true, isEmployee: true } }),
    db.project.findMany({ where: { companyId }, select: { id: true, code: true } }),
    db.invoice.findMany({ where: { companyId, isOpening: true, status: "POSTED" }, select: { number: true } }),
    db.bill.findMany({ where: { companyId, isOpening: true, status: "POSTED" }, select: { number: true, supplierId: true } }),
  ]);
  const by = (flag: "isCustomer" | "isSupplier" | "isEmployee") => new Map(parties.filter((p) => p[flag]).map((p) => [key(p.name), p.id]));
  return {
    customers: by("isCustomer"),
    suppliers: by("isSupplier"),
    employees: by("isEmployee"),
    projects: new Map(projects.map((p) => [key(p.code), p.id])),
    invoiceNumbers: new Set(invoices.map((i) => key(i.number))),
    billNumbers: new Set(bills.map((b) => key(b.number))),
  };
}

type Plan = { label: string; skip?: string; problems: string[]; save?: () => Promise<string> };

function date(value: string, label: string, problems: string[], required: boolean): string | null {
  if (!value) {
    if (required) problems.push(`${label} is empty.`);
    return null;
  }
  const iso = parseStatementDate(value);
  if (!iso) problems.push(`${label} "${value}" is not a date (use dd/mm/yyyy).`);
  return iso;
}

function plan(kind: ImportKind, row: ImportRow, l: Lookups, companyId: string, goLiveDate: string, db: Db, actor: Actor): Plan {
  const v = row.values;
  const problems: string[] = [];
  switch (kind) {
    case "customers": {
      const type = v.type ? CUSTOMER_TYPES[key(v.type).split(/[ /]/)[0]] : "COMMERCIAL";
      if (!type) problems.push(`Type "${v.type}" should be Residential, Commercial, Industrial or Government.`);
      const vds = readYesNo(v.withholdsVat);
      const ait = readYesNo(v.withholdsIncomeTax);
      if (vds === null) problems.push(`"Deducts VAT at source" should be Yes or No.`);
      if (ait === null) problems.push(`"Deducts income tax at source" should be Yes or No.`);
      if (l.customers.has(key(v.name))) return { label: v.name, skip: "A customer with this name already exists.", problems };
      return {
        label: v.name,
        problems,
        save: async () => {
          await createCustomer(
            db,
            {
              companyId,
              name: v.name,
              customerType: type ?? "COMMERCIAL",
              code: v.code,
              bin: v.bin,
              tin: v.tin,
              phone: v.phone,
              email: v.email,
              address: v.address,
              contactPerson: v.contactPerson,
              creditLimit: v.creditLimit ? money(v.creditLimit) : null,
              withholdsVat: vds ?? false,
              withholdsIncomeTax: ait ?? false,
            },
            actor,
          );
          l.customers.set(key(v.name), "new");
          return "Customer added.";
        },
      };
    }
    case "suppliers": {
      const foreign = readYesNo(v.foreign);
      if (foreign === null) problems.push(`"Foreign" should be Yes or No.`);
      const currency = (v.currency || (foreign ? "" : "BDT")).toUpperCase();
      if (foreign && !/^[A-Z]{3}$/.test(currency)) problems.push("A foreign supplier needs its currency, e.g. USD or CNY.");
      if (l.suppliers.has(key(v.name))) return { label: v.name, skip: "A supplier with this name already exists.", problems };
      return {
        label: v.name,
        problems,
        save: async () => {
          await createSupplier(
            db,
            {
              companyId,
              name: v.name,
              isForeign: foreign ?? false,
              currency,
              code: v.code,
              bin: v.bin,
              tin: v.tin,
              phone: v.phone,
              email: v.email,
              address: v.address,
              contactPerson: v.contactPerson,
              bankDetails: v.bankDetails,
              vdsRateCode: v.vdsRateCode,
              tdsRateCode: v.tdsRateCode,
            },
            actor,
          );
          l.suppliers.set(key(v.name), "new");
          return "Supplier added.";
        },
      };
    }
    case "employees": {
      if (l.employees.has(key(v.name))) return { label: v.name, skip: "An employee with this name already exists.", problems };
      return {
        label: v.name,
        problems,
        save: async () => {
          await createEmployee(db, { companyId, name: v.name, phone: v.phone }, actor);
          l.employees.set(key(v.name), "new");
          return "Employee added.";
        },
      };
    }
    case "opening-invoices": {
      const label = `${v.number} · ${v.customer}`;
      const customerId = l.customers.get(key(v.customer));
      if (!customerId) problems.push(`No customer named "${v.customer}". Import customers first.`);
      const day = date(v.date, "Date", problems, true);
      const due = date(v.dueDate, "Due date", problems, false);
      const projectId = v.project ? l.projects.get(key(v.project)) : null;
      if (v.project && !projectId) problems.push(`No project with code "${v.project}".`);
      if (!v.amount && !v.retention) problems.push("Enter what is still owed, or the retention held.");
      if (l.invoiceNumbers.has(key(`OB-${v.number}`))) return { label, skip: "Already brought forward.", problems };
      return {
        label,
        problems,
        save: async () => {
          const { number } = await recordOpeningInvoice(
            db,
            { companyId, goLiveDate, customerId: customerId!, number: v.number, date: day!, dueDate: due, amount: money(v.amount), retention: money(v.retention), projectId },
            actor,
          );
          l.invoiceNumbers.add(key(number));
          return `Brought forward as ${number}.`;
        },
      };
    }
    case "opening-bills": {
      const label = `${v.number} · ${v.supplier}`;
      const supplierId = l.suppliers.get(key(v.supplier));
      if (!supplierId) problems.push(`No supplier named "${v.supplier}". Import suppliers first.`);
      const day = date(v.date, "Date", problems, true);
      const due = date(v.dueDate, "Due date", problems, false);
      const projectId = v.project ? l.projects.get(key(v.project)) : null;
      if (v.project && !projectId) problems.push(`No project with code "${v.project}".`);
      if (!v.amount && !v.foreignAmount) problems.push("Enter what is still owed.");
      if (l.billNumbers.has(key(`OB-${v.number}`))) return { label, skip: "Already brought forward.", problems };
      return {
        label,
        problems,
        save: async () => {
          const { number } = await recordOpeningBill(
            db,
            {
              companyId,
              goLiveDate,
              supplierId: supplierId!,
              number: v.number,
              date: day!,
              dueDate: due,
              amount: money(v.amount),
              foreignAmount: money(v.foreignAmount),
              fxRate: v.fxRate,
              projectId,
            },
            actor,
          );
          l.billNumbers.add(key(number));
          return `Brought forward as ${number}.`;
        },
      };
    }
  }
}

/**
 * Checks (mode "check") or imports (mode "import") a CSV. Nothing is saved when the file itself is
 * unreadable, too long, or missing a required column.
 */
export async function importCsv(
  db: Db,
  input: { companyId: string; kind: ImportKind; text: string; goLiveDate?: string | null; mode: "check" | "import" },
  actor: Actor,
): Promise<{ results: RowResult[]; counts: Record<RowResult["outcome"], number> }> {
  const opening = input.kind === "opening-invoices" || input.kind === "opening-bills";
  if (!can(actor.roles, opening ? "documents.post" : "documents.draft")) {
    throw new LedgerError("NOT_ALLOWED", opening ? "Only an Accountant or Admin can bring balances over from the old books." : "Your role cannot add customers, suppliers or employees.");
  }
  const goLiveDate = input.goLiveDate?.trim() ?? "";
  if (opening && !/^\d{4}-\d{2}-\d{2}$/.test(goLiveDate)) throw new LedgerError("INVALID_INPUT", "Choose the go-live date.");
  const { rows, missing } = readTable(input.kind, input.text);
  if (missing.length) throw new LedgerError("INVALID_INPUT", `The file has no ${missing.join(", ")} column. Download the template to see the columns.`);
  if (rows.length === 0) throw new LedgerError("INVALID_INPUT", "The file has no rows under its header.");
  if (rows.length > MAX_IMPORT_ROWS) throw new LedgerError("INVALID_INPUT", `Import at most ${MAX_IMPORT_ROWS} rows at a time.`);

  const l = await lookups(db, input.companyId);
  const required = IMPORTS[input.kind].columns.filter((c) => "required" in c && c.required);
  const results: RowResult[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const empty = required.filter((c) => !row.values[c.key]).map((c) => c.header);
    const p = plan(input.kind, row, l, input.companyId, goLiveDate, db, actor);
    const problems = [...empty.map((h) => `${h} is empty.`), ...p.problems];
    const identity = key(p.label);
    if (seen.has(identity)) problems.push("The same row appears earlier in the file.");
    seen.add(identity);
    if (problems.length) {
      results.push({ line: row.line, label: p.label, outcome: "error", message: problems.join(" ") });
      continue;
    }
    if (p.skip) {
      results.push({ line: row.line, label: p.label, outcome: "skipped", message: p.skip });
      continue;
    }
    if (input.mode === "check" || !p.save) {
      results.push({ line: row.line, label: p.label, outcome: "ready", message: "Ready to import." });
      continue;
    }
    try {
      results.push({ line: row.line, label: p.label, outcome: "imported", message: await p.save() });
    } catch (error) {
      if (!isLedgerError(error)) throw error;
      results.push({ line: row.line, label: p.label, outcome: "error", message: error.message });
    }
  }
  const counts = { ready: 0, imported: 0, skipped: 0, error: 0 };
  for (const r of results) counts[r.outcome]++;
  return { results, counts };
}
