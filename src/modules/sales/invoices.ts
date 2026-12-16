/**
 * Sales invoices (PRD AR-2, AR-3 retention, TAX-3).
 *
 * A draft can be edited freely. Posting it creates one sales voucher:
 *   Dr Accounts receivable   (total − retention)      customer, project
 *   Dr Retention receivable  (retention, if any)      customer, project
 *   Cr Income account(s)     (value before VAT, per account)
 *   Cr Output VAT            (VAT total)
 * The invoice takes the sales voucher's serial (SV-2627-00001 → INV-2627-00001),
 * so Mushak 6.3 numbers have no gaps and never repeat.
 */
import { randomUUID } from "node:crypto";
import { fromDbDate, toDbDate } from "../../lib/dates.ts";
import { invoiceAmounts, lineAmounts } from "../../lib/invoice-math.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can } from "../../lib/permissions.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import { systemAccounts, type SystemAccount } from "../ledger/system-accounts.ts";
import type { Actor, Db, Tx, VoucherLineInput } from "../ledger/types.ts";
import { createAndPostVoucherInTx } from "../ledger/vouchers.ts";

export const MAX_INVOICE_LINES = 100;

export type InvoiceLineInput = {
  description: string;
  quantity: string;
  unit?: string | null;
  unitPrice: string;
  discount?: string | null;
  vatRateId?: string | null;
  incomeAccountId: string;
};

export type InvoiceInput = {
  companyId: string;
  customerId: string;
  projectId?: string | null;
  /** The project milestone this invoice bills. Set when the draft is created; editing keeps it. */
  milestoneId?: string | null;
  date: string;
  dueDate?: string | null;
  /** Percent of the total held back, e.g. "5". */
  retentionPercent?: string | null;
  notes?: string | null;
  lines: InvoiceLineInput[];
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function requireDate(value: string | null | undefined, label: string): string {
  if (!value || !ISO_DATE.test(value)) throw new LedgerError("INVALID_INPUT", `Choose the ${label}.`);
  return value;
}

/** Checks an invoice against the books and works out every amount. */
async function prepareInvoice(tx: Tx, input: InvoiceInput) {
  const date = requireDate(input.date, "invoice date");
  const dueDate = input.dueDate ? requireDate(input.dueDate, "due date") : null;
  if (dueDate && dueDate < date) throw new LedgerError("INVALID_INPUT", "The due date cannot be before the invoice date.");

  const customer = await tx.party.findFirst({
    where: { id: input.customerId, companyId: input.companyId, isCustomer: true },
  });
  if (!customer) throw new LedgerError("INVALID_INPUT", "Choose the customer.");
  if (!customer.active) throw new LedgerError("INVALID_INPUT", `${customer.name} is inactive.`);

  const projectId = input.projectId?.trim() || null;
  if (projectId) {
    const project = await tx.project.findFirst({ where: { id: projectId, companyId: input.companyId } });
    if (!project) throw new LedgerError("INVALID_INPUT", "The project was not found.");
    if (project.customerId && project.customerId !== customer.id) {
      throw new LedgerError("INVALID_INPUT", "That project belongs to a different customer.");
    }
    if (project.status === "CLOSED" || project.status === "CANCELLED") {
      throw new LedgerError("INVALID_INPUT", `Project ${project.code} is closed, so it cannot be billed.`);
    }
  }

  const milestoneId = input.milestoneId?.trim() || null;
  if (milestoneId) {
    const milestone = await tx.projectMilestone.findUnique({ where: { id: milestoneId } });
    if (!milestone || milestone.projectId !== projectId) {
      throw new LedgerError("INVALID_INPUT", "This invoice bills a project milestone, so keep that project on it.");
    }
  }

  if (input.lines.length === 0) throw new LedgerError("INVALID_INPUT", "Add at least one line.");
  if (input.lines.length > MAX_INVOICE_LINES) {
    throw new LedgerError("INVALID_INPUT", `An invoice can have at most ${MAX_INVOICE_LINES} lines.`);
  }

  const accountIds = [...new Set(input.lines.map((line) => line.incomeAccountId))];
  const accounts = await tx.account.findMany({
    where: { companyId: input.companyId, id: { in: accountIds } },
  });
  const accountById = new Map(accounts.map((account) => [account.id, account]));

  const rateIds = [...new Set(input.lines.flatMap((line) => (line.vatRateId ? [line.vatRateId] : [])))];
  const rates = await tx.taxRate.findMany({ where: { companyId: input.companyId, id: { in: rateIds } } });
  const rateById = new Map(rates.map((rate) => [rate.id, rate]));
  const day = toDbDate(date);
  const lineRates: (string | null)[] = [];

  const lines = input.lines.map((line, i) => {
    const label = `Line ${i + 1}`;
    const description = line.description.trim();
    if (!description) throw new LedgerError("INVALID_INPUT", `${label}: describe what was sold.`);
    if (description.length > 300) throw new LedgerError("INVALID_INPUT", `${label}: keep the description under 300 characters.`);

    const account = accountById.get(line.incomeAccountId);
    if (!account || account.type !== "INCOME" || account.isGroup || !account.active) {
      throw new LedgerError("INVALID_ACCOUNT", `${label}: choose an active income account.`);
    }

    let rate: string | null = null;
    if (line.vatRateId) {
      const taxRate = rateById.get(line.vatRateId);
      const inEffect =
        taxRate &&
        taxRate.kind === "VAT" &&
        taxRate.active &&
        taxRate.effectiveFrom <= day &&
        (!taxRate.effectiveTo || taxRate.effectiveTo >= day);
      if (!taxRate || !inEffect) {
        throw new LedgerError("INVALID_INPUT", `${label}: that VAT rate is not in effect on the invoice date.`);
      }
      rate = taxRate.rate.toString();
    }

    let amounts;
    try {
      amounts = lineAmounts({ quantity: line.quantity, unitPrice: line.unitPrice, discount: line.discount, vatRate: rate });
    } catch (error) {
      throw new LedgerError("INVALID_INPUT", `${label}: ${error instanceof Error ? error.message : "check the numbers."}`);
    }

    lineRates.push(rate);
    return {
      lineNo: i + 1,
      description,
      quantity: String(line.quantity).trim().replace(/,/g, ""),
      unit: line.unit?.trim() || null,
      unitPrice: fromPaisa(toPaisa(line.unitPrice)),
      discount: amounts.discount,
      vatRateId: line.vatRateId || null,
      vatAmount: amounts.vat,
      lineTotal: amounts.total,
      incomeAccountId: account.id,
    };
  });

  let totals;
  try {
    totals = invoiceAmounts(
      lines.map((line, i) => ({
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        discount: line.discount,
        vatRate: lineRates[i],
      })),
      input.retentionPercent?.trim() || null,
    );
  } catch (error) {
    throw new LedgerError("INVALID_INPUT", error instanceof Error ? error.message : "Check the retention.");
  }

  return {
    milestoneId,
    header: {
      customerId: customer.id,
      projectId,
      date: day,
      dueDate: dueDate ? toDbDate(dueDate) : null,
      subtotal: totals.subtotal,
      discountTotal: totals.discountTotal,
      vatTotal: totals.vatTotal,
      total: totals.total,
      retentionAmount: totals.retention,
      notes: input.notes?.trim() || null,
    },
    lines,
  };
}

function requirePermission(actor: Actor, permission: "documents.draft" | "documents.post", message: string) {
  if (!can(actor.roles, permission)) throw new LedgerError("NOT_ALLOWED", message);
}

export async function createDraftInvoice(db: Db, input: InvoiceInput, actor: Actor): Promise<{ id: string }> {
  return db.$transaction((tx) => createDraftInvoiceInTx(tx, input, actor));
}

/** Creates a draft invoice inside the caller's transaction; `recurringInvoiceId` links a draft made from a contract. */
export async function createDraftInvoiceInTx(
  tx: Tx,
  input: InvoiceInput & { recurringInvoiceId?: string | null },
  actor: Actor,
): Promise<{ id: string }> {
  requirePermission(actor, "documents.draft", "Your role cannot create invoices.");
  const { header, lines, milestoneId } = await prepareInvoice(tx, input);
  if (milestoneId) {
    const billed = await tx.invoice.findFirst({ where: { milestoneId } });
    if (billed) throw new LedgerError("INVALID_STATUS", `This milestone is already on ${billed.number}.`);
  }
  const invoice = await tx.invoice.create({
    data: {
      companyId: input.companyId,
      number: `DRAFT-${randomUUID().slice(0, 8).toUpperCase()}`,
      createdById: actor.id,
      milestoneId,
      recurringInvoiceId: input.recurringInvoiceId ?? null,
      ...header,
      lines: { create: lines },
    },
  });
  await writeAudit(tx, {
    companyId: input.companyId,
    userId: actor.id,
    action: "CREATE",
    entity: "invoice",
    entityId: invoice.id,
    after: { customerId: header.customerId, total: header.total, ...(input.recurringInvoiceId ? { recurringInvoiceId: input.recurringInvoiceId } : {}) },
  });
  return { id: invoice.id };
}

export async function updateDraftInvoice(
  db: Db,
  invoiceId: string,
  input: InvoiceInput,
  actor: Actor,
): Promise<{ id: string }> {
  requirePermission(actor, "documents.draft", "Your role cannot edit invoices.");
  return db.$transaction(async (tx) => {
    const existing = await tx.invoice.findUnique({ where: { id: invoiceId } });
    if (!existing || existing.companyId !== input.companyId) throw new LedgerError("NOT_FOUND", "Invoice not found.");
    if (existing.status !== "DRAFT") throw new LedgerError("INVALID_STATUS", "Only draft invoices can be edited.");

    const { header, lines } = await prepareInvoice(tx, { ...input, milestoneId: existing.milestoneId });
    await tx.invoiceLine.deleteMany({ where: { invoiceId } });
    await tx.invoice.update({ where: { id: invoiceId }, data: { ...header, lines: { create: lines } } });
    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "invoice",
      entityId: invoiceId,
      before: { total: existing.total.toString() },
      after: { total: header.total },
    });
    return { id: invoiceId };
  });
}

export async function cancelInvoice(db: Db, invoiceId: string, companyId: string, actor: Actor): Promise<void> {
  requirePermission(actor, "documents.draft", "Your role cannot cancel invoices.");
  await db.$transaction(async (tx) => {
    const updated = await tx.invoice.updateMany({
      where: { id: invoiceId, companyId, status: "DRAFT" },
      // A cancelled draft lets go of its milestone, so the milestone can be billed again.
      data: { status: "CANCELLED", milestoneId: null },
    });
    if (updated.count !== 1) {
      throw new LedgerError("INVALID_STATUS", "Only draft invoices can be cancelled. A posted invoice needs a credit note.");
    }
    await writeAudit(tx, { companyId, userId: actor.id, action: "CANCEL", entity: "invoice", entityId: invoiceId });
  });
}

/** Posts the invoice to the ledger and gives it its Mushak 6.3 serial number. */
export async function postInvoice(
  db: Db,
  invoiceId: string,
  companyId: string,
  actor: Actor,
): Promise<{ id: string; number: string; voucherNumber: string }> {
  requirePermission(actor, "documents.post", "Your role cannot post invoices.");

  return db.$transaction(async (tx) => {
    const invoice = await tx.invoice.findUnique({
      where: { id: invoiceId },
      include: { lines: { orderBy: { lineNo: "asc" } }, customer: true, company: true },
    });
    if (!invoice || invoice.companyId !== companyId) throw new LedgerError("NOT_FOUND", "Invoice not found.");
    if (invoice.status !== "DRAFT") throw new LedgerError("INVALID_STATUS", "Only draft invoices can be posted.");
    if (!invoice.company.bin) {
      throw new LedgerError(
        "INVALID_INPUT",
        "Add the company BIN under Settings → Company details before posting tax invoices.",
      );
    }

    const retention = toPaisa(invoice.retentionAmount.toString());
    const vat = toPaisa(invoice.vatTotal.toString());
    const receivable = toPaisa(invoice.total.toString()) - retention;
    const keys: SystemAccount[] = ["receivable"];
    if (vat > 0n) keys.push("outputVat");
    if (retention > 0n) keys.push("retention");
    const accounts = await systemAccounts(tx, companyId, keys, "sales invoices");

    const income = new Map<string, bigint>();
    for (const line of invoice.lines) {
      const net = toPaisa(line.lineTotal.toString()) - toPaisa(line.vatAmount.toString());
      income.set(line.incomeAccountId, (income.get(line.incomeAccountId) ?? 0n) + net);
    }

    const party = invoice.customerId;
    const project = invoice.projectId;
    const lines: VoucherLineInput[] = [];
    if (receivable > 0n) {
      lines.push({ accountId: accounts.receivable, debit: fromPaisa(receivable), partyId: party, projectId: project });
    }
    if (retention > 0n) {
      lines.push({ accountId: accounts.retention, debit: fromPaisa(retention), partyId: party, projectId: project, narration: "Retention" });
    }
    for (const [accountId, amount] of income) {
      if (amount > 0n) lines.push({ accountId, credit: fromPaisa(amount), projectId: project });
    }
    if (vat > 0n) {
      lines.push({ accountId: accounts.outputVat, credit: fromPaisa(vat), narration: "Output VAT" });
    }

    const date = fromDbDate(invoice.date);
    const voucher = await createAndPostVoucherInTx(
      tx,
      { companyId, type: "SALES", date, narration: `Sales invoice to ${invoice.customer.name}`, lines },
      actor,
    );

    const number = `INV-${voucher.number.slice(3)}`;
    await tx.voucher.update({ where: { id: voucher.id }, data: { reference: number } });
    const claimed = await tx.invoice.updateMany({
      where: { id: invoiceId, status: "DRAFT" },
      data: { status: "POSTED", number, mushakNumber: number, voucherId: voucher.id },
    });
    if (claimed.count !== 1) {
      throw new LedgerError("CONFLICT", "This invoice was just posted or changed by someone else. Reload the page.");
    }

    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "POST",
      entity: "invoice",
      entityId: invoiceId,
      after: { number, voucher: voucher.number, total: invoice.total.toString() },
    });
    return { id: invoiceId, number, voucherNumber: voucher.number };
  });
}

export async function listInvoices(
  db: Db,
  companyId: string,
  filter: { status?: "DRAFT" | "POSTED" | "CANCELLED"; customerId?: string } = {},
) {
  return db.invoice.findMany({
    where: {
      companyId,
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.customerId ? { customerId: filter.customerId } : {}),
    },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 200,
    include: { customer: { select: { name: true } } },
  });
}

export async function getInvoice(db: Db, companyId: string, invoiceId: string) {
  return db.invoice.findFirst({
    where: { id: invoiceId, companyId },
    include: {
      lines: {
        orderBy: { lineNo: "asc" },
        include: {
          incomeAccount: { select: { code: true, name: true } },
          vatRate: { select: { code: true, name: true, rate: true } },
        },
      },
      customer: true,
      company: true,
      project: { select: { code: true, name: true } },
      milestone: { select: { name: true } },
      recurringInvoice: { select: { name: true } },
      voucher: { select: { id: true, number: true, postedAt: true } },
      creditNotes: {
        where: { status: { not: "CANCELLED" } },
        orderBy: { createdAt: "asc" },
        select: { id: true, number: true, status: true, date: true, total: true },
      },
      createdBy: { select: { name: true } },
    },
  });
}
