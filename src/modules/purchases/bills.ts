/**
 * Purchase bills (PRD AP-2, TAX-2).
 *
 * A draft can be edited freely. Posting it creates one purchase voucher:
 *   Dr Expense or asset account, per line   value (plus VAT when it cannot be claimed)   project
 *   Dr 1410 Input VAT                       VAT, when it can be claimed
 *   Cr 2100 Accounts payable                total                                          supplier
 * Input VAT can be claimed only with the supplier's Mushak 6.3: the supplier has a BIN and
 * the bill carries their Mushak 6.3 number. Otherwise the VAT is part of the cost.
 * A foreign supplier's bill is in their currency at the bill's exchange rate; the payable
 * keeps the foreign amount so the exchange difference can be worked out when it is paid.
 * The bill takes the purchase voucher's serial: PU-2627-00001 → BILL-2627-00001.
 */
import { randomUUID } from "node:crypto";
import { billAmounts } from "../../lib/bill-math.ts";
import { IMPORT_TAX_ACCOUNTS, isImportTax, LANDED_COST_TYPES, perUnit, spreadByValue, type LandedCostType } from "../../lib/landed-cost.ts";
import { fromDbDate, toDbDate } from "../../lib/dates.ts";
import { toScaled } from "../../lib/invoice-math.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { can } from "../../lib/permissions.ts";
import { writeAudit } from "../ledger/audit.ts";
import { LedgerError } from "../ledger/errors.ts";
import { systemAccounts, type SystemAccount } from "../ledger/system-accounts.ts";
import type { Actor, Db, Tx, VoucherLineInput } from "../ledger/types.ts";
import { createAndPostVoucherInTx } from "../ledger/vouchers.ts";

export const MAX_BILL_LINES = 100;

export type BillLineInput = {
  description: string;
  quantity: string;
  unitPrice: string;
  vatRateId?: string | null;
  accountId: string;
  /** Overrides the bill's project for this line. */
  projectId?: string | null;
  /** On a landed-cost bill: what the line pays for (freight, duty, import VAT…). */
  costType?: string | null;
};

export type BillInput = {
  companyId: string;
  supplierId: string;
  /** The supplier's invoice or Mushak 6.3 number. */
  supplierInvoiceNo?: string | null;
  projectId?: string | null;
  date: string;
  dueDate?: string | null;
  /** Taka per unit of the supplier's currency; foreign bills only. */
  fxRate?: string | null;
  /** Makes this a landed-cost bill for the goods on a posted foreign bill. */
  importBillId?: string | null;
  notes?: string | null;
  lines: BillLineInput[];
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function requireDate(value: string | null | undefined, label: string): string {
  if (!value || !ISO_DATE.test(value)) throw new LedgerError("INVALID_INPUT", `Choose the ${label}.`);
  return value;
}

function requirePermission(actor: Actor, permission: "documents.draft" | "documents.post", message: string) {
  if (!can(actor.roles, permission)) throw new LedgerError("NOT_ALLOWED", message);
}

/** Whether a bill's VAT can be claimed as input VAT. */
export function inputVatClaimable(supplier: { isForeign: boolean; bin: string | null }, supplierInvoiceNo: string | null) {
  return !supplier.isForeign && Boolean(supplier.bin) && Boolean(supplierInvoiceNo);
}

async function checkProject(tx: Tx, companyId: string, projectId: string | null, label: string) {
  if (!projectId) return;
  const project = await tx.project.findFirst({ where: { id: projectId, companyId } });
  if (!project) throw new LedgerError("INVALID_INPUT", `${label}: the project was not found.`);
  if (project.status === "CLOSED" || project.status === "CANCELLED") {
    throw new LedgerError("INVALID_INPUT", `${label}: project ${project.code} is closed.`);
  }
}

/** Checks a bill against the books and works out every amount. */
async function prepareBill(tx: Tx, input: BillInput, exceptBillId?: string) {
  const date = requireDate(input.date, "bill date");
  const dueDate = input.dueDate ? requireDate(input.dueDate, "due date") : null;
  if (dueDate && dueDate < date) throw new LedgerError("INVALID_INPUT", "The due date cannot be before the bill date.");

  const supplier = await tx.party.findFirst({ where: { id: input.supplierId, companyId: input.companyId, isSupplier: true } });
  if (!supplier) throw new LedgerError("INVALID_INPUT", "Choose the supplier.");
  if (!supplier.active) throw new LedgerError("INVALID_INPUT", `${supplier.name} is inactive.`);

  const supplierInvoiceNo = input.supplierInvoiceNo?.trim() || null;
  if (supplierInvoiceNo && supplierInvoiceNo.length > 60) {
    throw new LedgerError("INVALID_INPUT", "Keep the supplier's invoice number under 60 characters.");
  }
  if (supplierInvoiceNo) {
    const sameNumber = await tx.bill.findMany({
      where: {
        companyId: input.companyId,
        supplierId: supplier.id,
        supplierInvoiceNo,
        status: { not: "CANCELLED" },
        ...(exceptBillId ? { id: { not: exceptBillId } } : {}),
      },
      include: { debitNotes: { where: { status: "POSTED", direction: "DECREASE" }, select: { subtotal: true } } },
    });
    // A posted bill whose whole value was taken back by debit notes (an Admin's "Edit") no longer
    // counts, so its corrected copy can carry the supplier's number again.
    const duplicate = sameNumber.find(
      (bill) =>
        bill.status !== "POSTED" ||
        bill.debitNotes.reduce((sum, note) => sum + toPaisa(note.subtotal.toString()), 0n) < toPaisa(bill.subtotal.toString()),
    );
    if (duplicate) {
      throw new LedgerError("INVALID_INPUT", `${supplier.name}'s invoice ${supplierInvoiceNo} is already entered as ${duplicate.number}.`);
    }
  }

  const currency = supplier.currency;
  const foreign = currency !== "BDT";

  const importBillId = input.importBillId?.trim() || null;
  const importBill = importBillId ? await tx.bill.findFirst({ where: { id: importBillId, companyId: input.companyId } }) : null;
  if (importBillId) {
    if (!importBill || importBill.status !== "POSTED" || importBill.currency === "BDT") {
      throw new LedgerError("INVALID_INPUT", "Choose the posted foreign bill whose goods these costs belong to.");
    }
    if (foreign) {
      throw new LedgerError("INVALID_INPUT", "Landed costs are paid in Taka: enter them from a local supplier, C&F agent or customs.");
    }
  }

  // A landed-cost bill belongs to the import's project unless another is chosen.
  const projectId = input.projectId?.trim() || importBill?.projectId || null;
  await checkProject(tx, input.companyId, projectId, "Bill");
  let fxRate = "1";
  if (foreign) {
    try {
      const scaled = toScaled(input.fxRate?.trim() || "0", 6, "Exchange rate");
      if (scaled <= 0n) throw new RangeError("zero");
      fxRate = `${scaled / 1_000_000n}.${(scaled % 1_000_000n).toString().padStart(6, "0")}`;
    } catch {
      throw new LedgerError("INVALID_INPUT", `Enter the exchange rate: Taka per ${currency} on the bill date.`);
    }
  }

  if (input.lines.length === 0) throw new LedgerError("INVALID_INPUT", "Add at least one line.");
  if (input.lines.length > MAX_BILL_LINES) {
    throw new LedgerError("INVALID_INPUT", `A bill can have at most ${MAX_BILL_LINES} lines.`);
  }

  const accountIds = [...new Set(input.lines.map((line) => line.accountId))];
  const accounts = await tx.account.findMany({ where: { companyId: input.companyId, id: { in: accountIds } } });
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const taxAccounts = importBill
    ? await tx.account.findMany({
        where: { companyId: input.companyId, code: { in: [...new Set(Object.values(IMPORT_TAX_ACCOUNTS))] }, active: true, isGroup: false },
      })
    : [];
  const rateIds = [...new Set(input.lines.flatMap((line) => (line.vatRateId ? [line.vatRateId] : [])))];
  const rates = await tx.taxRate.findMany({ where: { companyId: input.companyId, id: { in: rateIds } } });
  const rateById = new Map(rates.map((rate) => [rate.id, rate]));
  const day = toDbDate(date);

  const checked = [];
  for (const [i, line] of input.lines.entries()) {
    const label = `Line ${i + 1}`;
    const description = line.description.trim();
    if (!description) throw new LedgerError("INVALID_INPUT", `${label}: describe what was bought.`);
    if (description.length > 300) throw new LedgerError("INVALID_INPUT", `${label}: keep the description under 300 characters.`);

    const costType = line.costType?.trim() || null;
    if (importBill && !(LANDED_COST_TYPES as readonly string[]).includes(costType ?? "")) {
      throw new LedgerError("INVALID_INPUT", `${label}: choose what the cost is for (freight, duty, import VAT…).`);
    }
    if (!importBill && costType) {
      throw new LedgerError("INVALID_INPUT", `${label}: only a landed-cost bill has cost types.`);
    }
    if (isImportTax(costType)) {
      const code = IMPORT_TAX_ACCOUNTS[costType as LandedCostType];
      const taxAccount = taxAccounts.find((a) => a.code === code);
      if (!taxAccount) throw new LedgerError("INVALID_ACCOUNT", `${label}: account ${code} is missing or inactive.`);
      if (line.vatRateId) throw new LedgerError("INVALID_INPUT", `${label}: a tax paid at import carries no VAT of its own.`);
      checked.push({ line, description, account: taxAccount, rate: null, projectId: null, costType });
      continue;
    }

    const account = accountById.get(line.accountId);
    const usable =
      account &&
      !account.isGroup &&
      account.active &&
      (account.type === "EXPENSE" ||
        (account.type === "ASSET" &&
          !account.isCash &&
          !account.isBank &&
          !account.isMobileWallet &&
          !account.isReceivable &&
          !account.isTax));
    if (!usable) throw new LedgerError("INVALID_ACCOUNT", `${label}: choose an active expense, cost or asset account.`);

    let rate: string | null = null;
    if (line.vatRateId) {
      if (foreign) {
        throw new LedgerError("INVALID_INPUT", `${label}: a foreign bill has no VAT. Enter import VAT with the clearing costs.`);
      }
      const taxRate = rateById.get(line.vatRateId);
      const inEffect =
        taxRate &&
        taxRate.kind === "VAT" &&
        taxRate.active &&
        taxRate.effectiveFrom <= day &&
        (!taxRate.effectiveTo || taxRate.effectiveTo >= day);
      if (!taxRate || !inEffect) throw new LedgerError("INVALID_INPUT", `${label}: that VAT rate is not in effect on the bill date.`);
      rate = taxRate.rate.toString();
    }

    const lineProject = line.projectId?.trim() || null;
    await checkProject(tx, input.companyId, lineProject, label);
    checked.push({ line, description, account: account!, rate, projectId: lineProject, costType });
  }

  let amounts;
  try {
    amounts = billAmounts(
      checked.map((c) => ({ quantity: c.line.quantity, unitPrice: c.line.unitPrice, vatRate: c.rate })),
      currency,
      fxRate,
    );
  } catch (error) {
    throw new LedgerError("INVALID_INPUT", error instanceof Error ? error.message : "Check the numbers.");
  }

  const lines = checked.map((c, i) => ({
    lineNo: i + 1,
    description: c.description,
    quantity: String(c.line.quantity).trim().replace(/,/g, ""),
    unitPrice: fromPaisa(toPaisa(c.line.unitPrice)),
    vatRateId: c.line.vatRateId || null,
    vatAmount: amounts.lines[i].vat,
    lineTotal: amounts.lines[i].total,
    expenseAccountId: c.account.id,
    projectId: c.projectId,
    costType: c.costType as LandedCostType | null,
    isLandedCost: Boolean(importBill && c.costType && !isImportTax(c.costType)),
  }));

  return {
    supplier,
    header: {
      supplierId: supplier.id,
      supplierInvoiceNo,
      projectId,
      date: day,
      dueDate: dueDate ? toDbDate(dueDate) : null,
      currency,
      fxRate,
      isImport: Boolean(importBill),
      importBillId: importBill?.id ?? null,
      foreignTotal: amounts.foreignTotal,
      subtotal: amounts.subtotal,
      vatTotal: amounts.vatTotal,
      total: amounts.total,
      notes: input.notes?.trim() || null,
    },
    lines,
    bdtLines: amounts.lines,
  };
}

export async function createDraftBill(db: Db, input: BillInput, actor: Actor): Promise<{ id: string }> {
  requirePermission(actor, "documents.draft", "Your role cannot enter bills.");
  return db.$transaction(async (tx) => {
    const { header, lines } = await prepareBill(tx, input);
    const bill = await tx.bill.create({
      data: {
        companyId: input.companyId,
        number: `DRAFT-${randomUUID().slice(0, 8).toUpperCase()}`,
        createdById: actor.id,
        ...header,
        lines: { create: lines },
      },
    });
    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "CREATE",
      entity: "bill",
      entityId: bill.id,
      after: { supplierId: header.supplierId, total: header.total },
    });
    return { id: bill.id };
  });
}

export async function updateDraftBill(db: Db, billId: string, input: BillInput, actor: Actor): Promise<{ id: string }> {
  requirePermission(actor, "documents.draft", "Your role cannot edit bills.");
  return db.$transaction(async (tx) => {
    const existing = await tx.bill.findUnique({ where: { id: billId } });
    if (!existing || existing.companyId !== input.companyId) throw new LedgerError("NOT_FOUND", "Bill not found.");
    if (existing.status !== "DRAFT") throw new LedgerError("INVALID_STATUS", "Only draft bills can be edited.");
    const { header, lines } = await prepareBill(tx, input, billId);
    await tx.billLine.deleteMany({ where: { billId } });
    await tx.bill.update({ where: { id: billId }, data: { ...header, lines: { create: lines } } });
    await writeAudit(tx, {
      companyId: input.companyId,
      userId: actor.id,
      action: "UPDATE",
      entity: "bill",
      entityId: billId,
      before: { total: existing.total.toString() },
      after: { total: header.total },
    });
    return { id: billId };
  });
}

export async function cancelBill(db: Db, billId: string, companyId: string, actor: Actor): Promise<void> {
  requirePermission(actor, "documents.draft", "Your role cannot cancel bills.");
  await db.$transaction(async (tx) => {
    const updated = await tx.bill.updateMany({ where: { id: billId, companyId, status: "DRAFT" }, data: { status: "CANCELLED" } });
    if (updated.count !== 1) {
      throw new LedgerError("INVALID_STATUS", "Only draft bills can be cancelled. A posted bill needs a debit note.");
    }
    await writeAudit(tx, { companyId, userId: actor.id, action: "CANCEL", entity: "bill", entityId: billId });
  });
}

/** Posts the bill to the ledger. */
export async function postBill(
  db: Db,
  billId: string,
  companyId: string,
  actor: Actor,
): Promise<{ id: string; number: string; voucherNumber: string; inputVatClaimed: boolean }> {
  requirePermission(actor, "documents.post", "Your role cannot post bills.");

  return db.$transaction(async (tx) => {
    const bill = await tx.bill.findUnique({ where: { id: billId }, include: { lines: { orderBy: { lineNo: "asc" } } } });
    if (!bill || bill.companyId !== companyId) throw new LedgerError("NOT_FOUND", "Bill not found.");
    if (bill.status !== "DRAFT") throw new LedgerError("INVALID_STATUS", "Only draft bills can be posted.");

    // Work the amounts out again from the stored lines, against today's state of the books.
    const { supplier, header, bdtLines } = await prepareBill(
      tx,
      {
        companyId,
        supplierId: bill.supplierId,
        supplierInvoiceNo: bill.supplierInvoiceNo,
        projectId: bill.projectId,
        date: fromDbDate(bill.date),
        dueDate: bill.dueDate ? fromDbDate(bill.dueDate) : null,
        fxRate: bill.fxRate.toString(),
        importBillId: bill.importBillId,
        notes: bill.notes,
        lines: bill.lines.map((line) => ({
          description: line.description,
          quantity: line.quantity.toString(),
          unitPrice: line.unitPrice.toString(),
          vatRateId: line.vatRateId,
          accountId: line.expenseAccountId,
          projectId: line.projectId,
          costType: line.costType,
        })),
      },
      billId,
    );

    const claimable = inputVatClaimable(supplier, bill.supplierInvoiceNo);
    const vat = toPaisa(header.vatTotal);
    const keys: SystemAccount[] = ["payable"];
    if (claimable && vat > 0n) keys.push("inputVat");
    const accounts = await systemAccounts(tx, companyId, keys, "purchase bills");

    const lines: VoucherLineInput[] = bill.lines.map((line, i) => {
      const cost = toPaisa(bdtLines[i].netBdt) + (claimable ? 0n : toPaisa(bdtLines[i].vatBdt));
      return {
        accountId: line.expenseAccountId,
        debit: fromPaisa(cost),
        // Taxes paid at import are claimed back, so they are not project cost.
        projectId: isImportTax(line.costType) ? null : (line.projectId ?? bill.projectId),
        partyId: supplier.id,
        narration: line.description,
      };
    }).filter((line) => toPaisa(line.debit as string) > 0n);
    if (claimable && vat > 0n) {
      lines.push({ accountId: accounts.inputVat, debit: fromPaisa(vat), partyId: supplier.id, narration: "Input VAT" });
    }
    const foreign = header.currency !== "BDT";
    lines.push({
      accountId: accounts.payable,
      credit: header.total,
      partyId: supplier.id,
      projectId: bill.projectId,
      narration: bill.supplierInvoiceNo ? `Supplier invoice ${bill.supplierInvoiceNo}` : null,
      ...(foreign ? { currency: header.currency, fxRate: header.fxRate, foreignAmount: header.foreignTotal } : {}),
    });

    const voucher = await createAndPostVoucherInTx(
      tx,
      {
        companyId,
        type: "PURCHASE",
        date: fromDbDate(bill.date),
        narration: `Bill from ${supplier.name}${bill.supplierInvoiceNo ? `, invoice ${bill.supplierInvoiceNo}` : ""}`,
        reference: bill.supplierInvoiceNo,
        lines,
      },
      actor,
    );

    const number = `BILL-${voucher.number.slice(3)}`;
    const claimed = await tx.bill.updateMany({
      where: { id: billId, status: "DRAFT" },
      data: { status: "POSTED", number, voucherId: voucher.id },
    });
    if (claimed.count !== 1) throw new LedgerError("CONFLICT", "This bill was just posted or changed by someone else. Reload the page.");

    await writeAudit(tx, {
      companyId,
      userId: actor.id,
      action: "POST",
      entity: "bill",
      entityId: billId,
      after: { number, voucher: voucher.number, total: header.total, inputVatClaimed: claimable },
    });
    return { id: billId, number, voucherNumber: voucher.number, inputVatClaimed: claimable && vat > 0n };
  });
}

export async function listBills(
  db: Db,
  companyId: string,
  filter: { status?: "DRAFT" | "POSTED" | "CANCELLED"; supplierId?: string } = {},
) {
  return db.bill.findMany({
    where: {
      companyId,
      ...(filter.status ? { status: filter.status } : {}),
      ...(filter.supplierId ? { supplierId: filter.supplierId } : {}),
    },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 200,
    include: { supplier: { select: { name: true } } },
  });
}

export async function getBill(db: Db, companyId: string, billId: string) {
  return db.bill.findFirst({
    where: { id: billId, companyId },
    include: {
      lines: {
        orderBy: { lineNo: "asc" },
        include: {
          expenseAccount: { select: { code: true, name: true } },
          vatRate: { select: { code: true, name: true, rate: true } },
          project: { select: { code: true } },
        },
      },
      supplier: true,
      company: true,
      project: { select: { id: true, code: true, name: true } },
      voucher: { select: { id: true, number: true, postedAt: true } },
      createdBy: { select: { name: true } },
      importBill: { select: { id: true, number: true, supplier: { select: { name: true } } } },
      debitNotes: {
        where: { status: { not: "CANCELLED" } },
        orderBy: { createdAt: "asc" },
        select: { id: true, number: true, status: true, date: true, direction: true, total: true },
      },
    },
  });
}

/**
 * The landed cost of the goods on a foreign bill (PRD AP-5): their value in Taka plus the costs
 * on posted landed-cost bills, spread over the lines by value, with the cost per unit.
 * Import VAT, AT and AIT are listed apart: they are claimed back, not cost.
 */
export async function landedCostSummary(db: Db, companyId: string, importBillId: string) {
  const bill = await db.bill.findFirst({
    where: { id: importBillId, companyId },
    include: {
      lines: { orderBy: { lineNo: "asc" } },
      landedCosts: {
        where: { status: { not: "CANCELLED" } },
        orderBy: [{ date: "asc" }, { createdAt: "asc" }],
        include: { supplier: { select: { name: true, bin: true, isForeign: true } }, lines: true },
      },
    },
  });
  if (!bill || bill.currency === "BDT") return null;

  const values = billAmounts(
    bill.lines.map((line) => ({ quantity: line.quantity.toString(), unitPrice: line.unitPrice.toString() })),
    bill.currency,
    bill.fxRate.toString(),
  ).lines.map((line) => line.netBdt);

  let capitalized = 0n;
  const taxes = { importVat: 0n, advanceTax: 0n, advanceIncomeTax: 0n };
  const byType = new Map<string, bigint>();
  for (const landed of bill.landedCosts) {
    if (landed.status !== "POSTED") continue;
    const claimable = inputVatClaimable(landed.supplier, landed.supplierInvoiceNo);
    for (const line of landed.lines) {
      const net = toPaisa(line.lineTotal.toString()) - toPaisa(line.vatAmount.toString());
      if (line.costType === "IMPORT_VAT") taxes.importVat += net;
      else if (line.costType === "ADVANCE_TAX") taxes.advanceTax += net;
      else if (line.costType === "ADVANCE_INCOME_TAX") taxes.advanceIncomeTax += net;
      else {
        const cost = net + (claimable ? 0n : toPaisa(line.vatAmount.toString()));
        capitalized += cost;
        const type = line.costType ?? "OTHER";
        byType.set(type, (byType.get(type) ?? 0n) + cost);
      }
    }
  }

  const shares = spreadByValue(fromPaisa(capitalized), values);
  const equipmentValue = values.reduce((sum, value) => sum + toPaisa(value), 0n);
  return {
    currency: bill.currency,
    equipmentValue: fromPaisa(equipmentValue),
    capitalized: fromPaisa(capitalized),
    landedTotal: fromPaisa(equipmentValue + capitalized),
    importVat: fromPaisa(taxes.importVat),
    advanceTax: fromPaisa(taxes.advanceTax),
    advanceIncomeTax: fromPaisa(taxes.advanceIncomeTax),
    taxesClaimed: fromPaisa(taxes.importVat + taxes.advanceTax + taxes.advanceIncomeTax),
    byType: [...byType.entries()].map(([type, amount]) => ({ type, amount: fromPaisa(amount) })),
    lines: bill.lines.map((line, i) => ({
      description: line.description,
      quantity: line.quantity.toString(),
      value: values[i],
      share: shares[i],
      landed: fromPaisa(toPaisa(values[i]) + toPaisa(shares[i])),
      perUnit: perUnit(values[i], shares[i], line.quantity.toString()),
    })),
    bills: bill.landedCosts.map((landed) => ({
      id: landed.id,
      number: landed.number,
      status: landed.status,
      supplier: landed.supplier.name,
      total: landed.total.toString(),
    })),
  };
}

/** Posted foreign bills, newest first: the imports a landed-cost bill can belong to. */
export async function importBillOptions(db: Db, companyId: string) {
  const bills = await db.bill.findMany({
    where: { companyId, status: "POSTED", currency: { not: "BDT" } },
    orderBy: [{ date: "desc" }],
    take: 100,
    select: { id: true, number: true, supplierInvoiceNo: true, currency: true, foreignTotal: true, projectId: true, supplier: { select: { name: true } } },
  });
  return bills.map((bill) => ({
    id: bill.id,
    projectId: bill.projectId,
    label: `${bill.number} · ${bill.supplier.name} · ${bill.currency} ${bill.foreignTotal?.toString() ?? ""}${bill.supplierInvoiceNo ? ` · ${bill.supplierInvoiceNo}` : ""}`,
  }));
}
