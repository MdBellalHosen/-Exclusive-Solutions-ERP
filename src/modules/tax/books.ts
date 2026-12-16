/**
 * VAT and tax books from posted documents (PRD TAX-4 to TAX-7):
 * the purchase book (Mushak 6.1), the sales book (Mushak 6.2), the Mushak 9.1 return figures,
 * and the VDS and income tax registers. Nothing here posts; it reads what is posted.
 */
import { toDbDate } from "../../lib/dates.ts";
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { buildReturn, monthBounds, purchaseNote, supplyNote, type NoteFigures } from "../../lib/vat-return.ts";
import { SYSTEM_ACCOUNT_CODES } from "../ledger/system-accounts.ts";
import type { Db } from "../ledger/types.ts";
import { inputVatClaimable } from "../purchases/bills.ts";

const paisa = (value: { toString(): string } | null | undefined) => toPaisa(value?.toString() ?? "0");
const between = (from: string, to: string) => ({ gte: toDbDate(from), lte: toDbDate(to) });
const summary = (lines: { description: string }[]) =>
  lines.length === 0 ? "" : lines.length === 1 ? lines[0].description : `${lines[0].description} and ${lines.length - 1} more`;
const unique = (values: (string | null)[]) => [...new Set(values.filter((v): v is string => Boolean(v)))];
/** Import charges that are taxes or duties rather than purchases, so they stay out of Part 4. */
const NOT_PURCHASES = new Set(["ADVANCE_INCOME_TAX", "CUSTOMS_DUTY", "REGULATORY_DUTY", "SUPPLEMENTARY_DUTY"]);
const isForeignBill = (bill: { currency: string; supplier: { isForeign: boolean } }) => bill.supplier.isForeign || bill.currency !== "BDT";

export type SalesBookRow = {
  kind: "INVOICE" | "CREDIT_NOTE";
  id: string;
  date: Date;
  number: string;
  mushakNumber: string | null;
  /** For a credit note: the invoice it changes. */
  against: string | null;
  customer: string;
  bin: string | null;
  description: string;
  value: string;
  vat: string;
  total: string;
  vdsDeducted: string;
  certificates: string[];
};

/** Sales book (Mushak 6.2): every posted invoice and credit note in the period, in date order. */
export async function salesBook(db: Db, companyId: string, from: string, to: string) {
  const posted = { companyId, status: "POSTED" as const, date: between(from, to) };
  const [invoices, creditNotes] = await Promise.all([
    db.invoice.findMany({
      // Unpaid invoices brought over at go-live had their VAT in the old books.
      where: { ...posted, isOpening: false },
      orderBy: [{ date: "asc" }, { number: "asc" }],
      include: {
        customer: { select: { name: true, bin: true } },
        lines: { orderBy: { lineNo: "asc" }, select: { description: true } },
        allocations: { where: { voucher: { status: "POSTED" } }, select: { vdsAmount: true, certificateNo: true } },
      },
    }),
    db.creditNote.findMany({
      where: posted,
      orderBy: [{ date: "asc" }, { number: "asc" }],
      include: { invoice: { select: { number: true, mushakNumber: true, customer: { select: { name: true, bin: true } } } } },
    }),
  ]);

  const rows: SalesBookRow[] = [
    ...invoices.map((invoice) => {
      const vds = invoice.allocations.reduce((sum, a) => sum + paisa(a.vdsAmount), 0n);
      return {
        kind: "INVOICE" as const,
        id: invoice.id,
        date: invoice.date,
        number: invoice.number,
        mushakNumber: invoice.mushakNumber,
        against: null,
        customer: invoice.customer.name,
        bin: invoice.customer.bin,
        description: summary(invoice.lines),
        value: fromPaisa(paisa(invoice.subtotal) - paisa(invoice.discountTotal)),
        vat: fromPaisa(paisa(invoice.vatTotal)),
        total: fromPaisa(paisa(invoice.total)),
        vdsDeducted: fromPaisa(vds),
        certificates: vds === 0n ? [] : unique(invoice.allocations.filter((a) => paisa(a.vdsAmount) !== 0n).map((a) => a.certificateNo)),
      };
    }),
    ...creditNotes.map((note) => ({
      kind: "CREDIT_NOTE" as const,
      id: note.id,
      date: note.date,
      number: note.number,
      mushakNumber: note.mushakNumber,
      against: note.invoice.mushakNumber ?? note.invoice.number,
      customer: note.invoice.customer.name,
      bin: note.invoice.customer.bin,
      description: `Credit note (Mushak 6.7) on ${note.invoice.number}`,
      value: fromPaisa(-paisa(note.subtotal)),
      vat: fromPaisa(-paisa(note.vatTotal)),
      total: fromPaisa(-paisa(note.total)),
      vdsDeducted: "0.00",
      certificates: [],
    })),
  ].sort((a, b) => a.date.getTime() - b.date.getTime() || a.number.localeCompare(b.number));

  const sum = (pick: (row: SalesBookRow) => string) => fromPaisa(rows.reduce((s, r) => s + toPaisa(pick(r)), 0n));
  return { rows, totals: { value: sum((r) => r.value), vat: sum((r) => r.vat), total: sum((r) => r.total), vdsDeducted: sum((r) => r.vdsDeducted) } };
}

export type PurchaseBookRow = {
  kind: "BILL" | "DEBIT_NOTE";
  id: string;
  billId: string;
  date: Date;
  number: string;
  /** The supplier's Mushak 6.3 (or for a debit note, their 6.7 or 6.8) number. */
  supplierDocNo: string | null;
  supplier: string;
  bin: string | null;
  imported: boolean;
  description: string;
  value: string;
  vat: string;
  /** Advance tax paid at import. */
  advanceTax: string;
  /** Whether the VAT on it is claimed as input tax. */
  claimable: boolean;
  vdsWithheld: string;
  certificates: string[];
};

/** Purchase book (Mushak 6.1): every posted bill and debit note in the period, in date order. */
export async function purchaseBook(db: Db, companyId: string, from: string, to: string) {
  const posted = { companyId, status: "POSTED" as const, date: between(from, to) };
  const [bills, debitNotes] = await Promise.all([
    db.bill.findMany({
      where: { ...posted, isOpening: false },
      orderBy: [{ date: "asc" }, { number: "asc" }],
      include: {
        supplier: { select: { name: true, bin: true, isForeign: true } },
        lines: { orderBy: { lineNo: "asc" }, select: { description: true, lineTotal: true, vatAmount: true, costType: true } },
        allocations: { where: { voucher: { status: "POSTED" } }, select: { vdsAmount: true, voucherId: true } },
      },
    }),
    db.debitNote.findMany({
      where: posted,
      orderBy: [{ date: "asc" }, { number: "asc" }],
      include: {
        bill: { select: { id: true, number: true, supplierInvoiceNo: true, currency: true, supplier: { select: { name: true, bin: true, isForeign: true } } } },
      },
    }),
  ]);
  const voucherIds = unique(bills.flatMap((b) => b.allocations.filter((a) => paisa(a.vdsAmount) !== 0n).map((a) => a.voucherId)));
  const certificates = voucherIds.length
    ? await db.vdsCertificate.findMany({ where: { companyId, voucherId: { in: voucherIds } }, select: { voucherId: true, number: true } })
    : [];

  const rows: PurchaseBookRow[] = [
    ...bills.map((bill) => {
      let value = 0n;
      let vat = 0n;
      let advanceTax = 0n;
      for (const line of bill.lines) {
        const total = paisa(line.lineTotal);
        if (line.costType === "IMPORT_VAT") vat += total;
        else if (line.costType === "ADVANCE_TAX") advanceTax += total;
        else if (line.costType === "ADVANCE_INCOME_TAX") continue;
        else {
          value += total - paisa(line.vatAmount);
          vat += paisa(line.vatAmount);
        }
      }
      const vds = bill.allocations.reduce((sum, a) => sum + paisa(a.vdsAmount), 0n);
      const vouchers = new Set(bill.allocations.filter((a) => paisa(a.vdsAmount) !== 0n).map((a) => a.voucherId));
      const foreign = isForeignBill(bill);
      return {
        kind: "BILL" as const,
        id: bill.id,
        billId: bill.id,
        date: bill.date,
        number: bill.number,
        supplierDocNo: bill.supplierInvoiceNo,
        supplier: bill.supplier.name,
        bin: bill.supplier.bin,
        imported: foreign || bill.isImport,
        description: summary(bill.lines),
        // A foreign bill's lines are in its own currency; its BDT value is on the bill.
        value: fromPaisa(foreign ? paisa(bill.subtotal) : value),
        vat: fromPaisa(vat),
        advanceTax: fromPaisa(advanceTax),
        claimable: bill.lines.some((l) => l.costType === "IMPORT_VAT") || (!foreign && inputVatClaimable(bill.supplier, bill.supplierInvoiceNo)),
        vdsWithheld: fromPaisa(vds),
        certificates: certificates.filter((c) => vouchers.has(c.voucherId)).map((c) => c.number),
      };
    }),
    ...debitNotes.map((note) => {
      const sign = note.direction === "DECREASE" ? -1n : 1n;
      return {
        kind: "DEBIT_NOTE" as const,
        id: note.id,
        billId: note.bill.id,
        date: note.date,
        number: note.number,
        supplierDocNo: note.supplierDocNo,
        supplier: note.bill.supplier.name,
        bin: note.bill.supplier.bin,
        imported: isForeignBill(note.bill),
        description: `${note.direction === "DECREASE" ? "Decrease" : "Increase"} on ${note.bill.number}: ${note.reason}`,
        value: fromPaisa(sign * paisa(note.subtotal)),
        vat: fromPaisa(sign * paisa(note.vatTotal)),
        advanceTax: "0.00",
        claimable: !isForeignBill(note.bill) && inputVatClaimable(note.bill.supplier, note.bill.supplierInvoiceNo),
        vdsWithheld: "0.00",
        certificates: [],
      };
    }),
  ].sort((a, b) => a.date.getTime() - b.date.getTime() || a.number.localeCompare(b.number));

  const sum = (pick: (row: PurchaseBookRow) => string) => fromPaisa(rows.reduce((s, r) => s + toPaisa(pick(r)), 0n));
  return {
    rows,
    totals: {
      value: sum((r) => r.value),
      vat: sum((r) => r.vat),
      claimableVat: sum((r) => (r.claimable ? r.vat : "0")),
      advanceTax: sum((r) => r.advanceTax),
      vdsWithheld: sum((r) => r.vdsWithheld),
    },
  };
}

/** Mushak 9.1 figures for one month ("2026-12"), from the month's posted documents. */
export async function vatReturn(db: Db, companyId: string, month: string) {
  const { from, to, label } = monthBounds(month);
  const posted = { companyId, status: "POSTED" as const, date: between(from, to) };
  const inPeriod = { companyId, voucher: { status: "POSTED" as const, date: between(from, to) } };
  const [invoices, creditNotes, bills, debitNotes, supplierVds, customerVds] = await Promise.all([
    db.invoice.findMany({ where: { ...posted, isOpening: false }, select: { lines: { select: { lineTotal: true, vatAmount: true, vatRate: { select: { code: true, rate: true } } } } } }),
    db.creditNote.aggregate({ where: posted, _sum: { vatTotal: true }, _count: true }),
    db.bill.findMany({
      where: { ...posted, isOpening: false },
      select: {
        currency: true,
        subtotal: true,
        supplierInvoiceNo: true,
        supplier: { select: { bin: true, isForeign: true } },
        lines: { select: { lineTotal: true, vatAmount: true, costType: true, vatRate: { select: { code: true, rate: true } } } },
        landedCosts: { where: { status: "POSTED" }, select: { lines: { where: { costType: "IMPORT_VAT" }, select: { id: true } } } },
      },
    }),
    db.debitNote.findMany({
      where: posted,
      select: { direction: true, vatTotal: true, bill: { select: { currency: true, supplierInvoiceNo: true, supplier: { select: { bin: true, isForeign: true } } } } },
    }),
    db.allocation.aggregate({ where: { ...inPeriod, billId: { not: null } }, _sum: { vdsAmount: true } }),
    db.allocation.findMany({
      where: { ...inPeriod, invoiceId: { not: null }, vdsAmount: { not: 0 } },
      select: {
        vdsAmount: true,
        certificateNo: true,
        voucher: { select: { id: true, number: true, date: true } },
        invoice: { select: { number: true, customer: { select: { name: true } } } },
      },
    }),
  ]);

  const supplies = new Map<number, NoteFigures>();
  const purchases = new Map<number, NoteFigures>();
  const adjustments = new Map<number, bigint>();
  const add = (map: Map<number, NoteFigures>, note: number, value: bigint, vat: bigint) => {
    const f = map.get(note) ?? { value: 0n, sd: 0n, vat: 0n };
    map.set(note, { value: f.value + value, sd: f.sd, vat: f.vat + vat });
  };
  const adjust = (note: number, amount: bigint) => adjustments.set(note, (adjustments.get(note) ?? 0n) + amount);
  const rateOf = (rate: { code: string; rate: { toString(): string } } | null) => (rate ? { code: rate.code, rate: rate.rate.toString() } : null);

  for (const invoice of invoices) {
    for (const line of invoice.lines) {
      const vat = paisa(line.vatAmount);
      add(supplies, supplyNote(rateOf(line.vatRate)), paisa(line.lineTotal) - vat, vat);
    }
  }
  adjust(31, paisa(creditNotes._sum.vatTotal));

  for (const bill of bills) {
    if (isForeignBill(bill)) {
      // Imported goods: the VAT is paid at customs and arrives on a landed-cost bill.
      const vatAtCustoms = bill.landedCosts.some((lc) => lc.lines.length > 0);
      add(purchases, vatAtCustoms ? 15 : 13, paisa(bill.subtotal), 0n);
      continue;
    }
    const claimable = inputVatClaimable(bill.supplier, bill.supplierInvoiceNo);
    for (const line of bill.lines) {
      const total = paisa(line.lineTotal);
      if (line.costType === "IMPORT_VAT") add(purchases, 15, 0n, total);
      else if (line.costType === "ADVANCE_TAX") adjust(30, total);
      else if (line.costType && NOT_PURCHASES.has(line.costType)) continue;
      else {
        const vat = paisa(line.vatAmount);
        add(purchases, purchaseNote({ rate: rateOf(line.vatRate), vat, claimable, imported: false }), total - vat, vat);
      }
    }
  }

  // A supplier's credit note (6.7) cuts the input tax we claimed; their debit note (6.8) adds to it.
  for (const note of debitNotes) {
    if (isForeignBill(note.bill) || !inputVatClaimable(note.bill.supplier, note.bill.supplierInvoiceNo)) continue;
    adjust(note.direction === "DECREASE" ? 27 : 32, paisa(note.vatTotal));
  }

  adjust(24, paisa(supplierVds._sum.vdsAmount));
  const waitingForCertificate = customerVds.filter((a) => !a.certificateNo);
  for (const a of customerVds) if (a.certificateNo) adjust(29, paisa(a.vdsAmount));

  return {
    month,
    label,
    from,
    to,
    ...buildReturn({ supplies, purchases, adjustments }),
    counts: { invoices: invoices.length, creditNotes: creditNotes._count, bills: bills.length, debitNotes: debitNotes.length },
    waitingForCertificate: waitingForCertificate.map((a) => ({
      voucherId: a.voucher.id,
      voucher: a.voucher.number,
      date: a.voucher.date,
      invoice: a.invoice?.number ?? "",
      customer: a.invoice?.customer.name ?? "",
      amount: fromPaisa(paisa(a.vdsAmount)),
    })),
  };
}

async function accountBalance(db: Db, companyId: string, code: string, asOf: string): Promise<bigint> {
  const account = await db.account.findFirst({ where: { companyId, code }, select: { id: true } });
  if (!account) return 0n;
  const sums = await db.ledgerEntry.aggregate({
    where: { companyId, accountId: account.id, date: { lte: toDbDate(asOf) } },
    _sum: { debit: true, credit: true },
  });
  return paisa(sums._sum.debit) - paisa(sums._sum.credit);
}

/**
 * Tax withheld on payments and receipts in the period (PRD TAX-4, TAX-5).
 * kind "VDS": VAT deducted at source; "INCOME_TAX": TDS we withheld and AIT customers deducted.
 */
export async function withholdingRegister(db: Db, companyId: string, kind: "VDS" | "INCOME_TAX", from: string, to: string) {
  const inPeriod = {
    companyId,
    voucher: { status: "POSTED" as const, date: between(from, to) },
    ...(kind === "VDS" ? { vdsAmount: { not: 0 } } : { incomeTaxAmount: { not: 0 } }),
  };
  const [withheld, deducted] = await Promise.all([
    db.allocation.findMany({
      where: { ...inPeriod, billId: { not: null } },
      orderBy: [{ voucher: { date: "asc" } }, { voucher: { number: "asc" } }],
      select: {
        vdsAmount: true,
        incomeTaxAmount: true,
        voucher: { select: { id: true, number: true, date: true } },
        bill: { select: { number: true, supplierInvoiceNo: true, supplier: { select: { name: true, bin: true, tin: true } } } },
      },
    }),
    db.allocation.findMany({
      where: { ...inPeriod, invoiceId: { not: null } },
      orderBy: [{ voucher: { date: "asc" } }, { voucher: { number: "asc" } }],
      select: {
        vdsAmount: true,
        incomeTaxAmount: true,
        certificateNo: true,
        voucher: { select: { id: true, number: true, date: true } },
        invoice: { select: { number: true, mushakNumber: true, customer: { select: { name: true, bin: true, tin: true } } } },
      },
    }),
  ]);
  const certificates =
    kind === "VDS" && withheld.length
      ? await db.vdsCertificate.findMany({
          where: { companyId, voucherId: { in: unique(withheld.map((w) => w.voucher.id)) } },
          select: { voucherId: true, number: true },
        })
      : [];
  const amountOf = (a: { vdsAmount: { toString(): string }; incomeTaxAmount: { toString(): string } }) =>
    paisa(kind === "VDS" ? a.vdsAmount : a.incomeTaxAmount);

  const codes =
    kind === "VDS"
      ? { payable: SYSTEM_ACCOUNT_CODES.vdsPayable, claimable: SYSTEM_ACCOUNT_CODES.vdsClaimable }
      : { payable: SYSTEM_ACCOUNT_CODES.tdsPayable, claimable: SYSTEM_ACCOUNT_CODES.aitClaimable };
  const [payable, claimable] = await Promise.all([
    accountBalance(db, companyId, codes.payable, to),
    accountBalance(db, companyId, codes.claimable, to),
  ]);

  const withheldRows = withheld.map((w) => ({
    voucherId: w.voucher.id,
    voucher: w.voucher.number,
    date: w.voucher.date,
    party: w.bill?.supplier.name ?? "",
    taxId: (kind === "VDS" ? w.bill?.supplier.bin : w.bill?.supplier.tin) ?? null,
    document: w.bill ? `${w.bill.number}${w.bill.supplierInvoiceNo ? ` (${w.bill.supplierInvoiceNo})` : ""}` : "",
    amount: fromPaisa(amountOf(w)),
    certificate: certificates.find((c) => c.voucherId === w.voucher.id)?.number ?? null,
  }));
  const deductedRows = deducted.map((d) => ({
    voucherId: d.voucher.id,
    voucher: d.voucher.number,
    date: d.voucher.date,
    party: d.invoice?.customer.name ?? "",
    taxId: (kind === "VDS" ? d.invoice?.customer.bin : d.invoice?.customer.tin) ?? null,
    document: d.invoice ? (d.invoice.mushakNumber ? `${d.invoice.number} (${d.invoice.mushakNumber})` : d.invoice.number) : "",
    amount: fromPaisa(amountOf(d)),
    certificate: kind === "VDS" ? d.certificateNo : null,
  }));
  const total = (rows: { amount: string }[]) => fromPaisa(rows.reduce((s, r) => s + toPaisa(r.amount), 0n));
  return {
    withheld: withheldRows,
    deducted: deductedRows,
    totals: { withheld: total(withheldRows), deducted: total(deductedRows) },
    /** Still to deposit with the government on the last day (credit balance shown as positive). */
    toDeposit: fromPaisa(-payable),
    /** Still to claim or adjust on the last day. */
    toClaim: fromPaisa(claimable),
  };
}
