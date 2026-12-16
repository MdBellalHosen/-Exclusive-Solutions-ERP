/** The tax books as spreadsheet rows, for the CSV download. */
import { fromDbDate } from "../../lib/dates.ts";
import type { Db } from "../ledger/types.ts";
import { purchaseBook, salesBook, vatReturn, withholdingRegister } from "./books.ts";

export const TAX_BOOKS = ["return", "sales", "purchases", "vds", "income-tax"] as const;
export type TaxBook = (typeof TAX_BOOKS)[number];

type Rows = (string | number | null)[][];

export async function taxBookRows(db: Db, companyId: string, book: TaxBook, period: { month: string; from: string; to: string }) {
  if (book === "return") {
    const r = await vatReturn(db, companyId, period.month);
    const rows: Rows = [[`Mushak 9.1 figures for ${r.label}`], ["Note", "Item", "Value", "SD", "VAT"]];
    for (const line of [...r.supplies, ...r.purchases, ...r.increasing, ...r.decreasing]) {
      rows.push([line.note, line.label, line.value, line.sd, line.vat]);
    }
    rows.push([34, "Net payable VAT for the tax period (9c - 23b + 28 - 33)", null, null, r.netPayable]);
    return { name: `mushak-9.1-${r.month}`, rows };
  }
  if (book === "sales") {
    const { rows: data, totals } = await salesBook(db, companyId, period.from, period.to);
    const rows: Rows = [
      ["Date", "Document", "Mushak no.", "Against", "Customer", "Customer BIN", "Description", "Value", "VAT", "Total", "VDS deducted", "Mushak 6.6 received"],
      ...data.map((r) => [fromDbDate(r.date), r.number, r.mushakNumber, r.against, r.customer, r.bin, r.description, r.value, r.vat, r.total, r.vdsDeducted, r.certificates.join(" ")]),
      ["Total", null, null, null, null, null, null, totals.value, totals.vat, totals.total, totals.vdsDeducted, null],
    ];
    return { name: `mushak-6.2-sales-book-${period.from}-to-${period.to}`, rows };
  }
  if (book === "purchases") {
    const { rows: data, totals } = await purchaseBook(db, companyId, period.from, period.to);
    const rows: Rows = [
      ["Date", "Document", "Supplier's Mushak no.", "Supplier", "Supplier BIN", "Import", "Description", "Value", "VAT", "AT", "Input VAT claimed", "VDS withheld", "Mushak 6.6 issued"],
      ...data.map((r) => [
        fromDbDate(r.date),
        r.number,
        r.supplierDocNo,
        r.supplier,
        r.bin,
        r.imported ? "Yes" : "No",
        r.description,
        r.value,
        r.vat,
        r.advanceTax,
        r.claimable ? "Yes" : "No",
        r.vdsWithheld,
        r.certificates.join(" "),
      ]),
      ["Total", null, null, null, null, null, null, totals.value, totals.vat, totals.advanceTax, totals.claimableVat, totals.vdsWithheld, null],
    ];
    return { name: `mushak-6.1-purchase-book-${period.from}-to-${period.to}`, rows };
  }
  const register = await withholdingRegister(db, companyId, book === "vds" ? "VDS" : "INCOME_TAX", period.from, period.to);
  const vds = book === "vds";
  const rows: Rows = [
    [vds ? "VAT we deducted from suppliers" : "Income tax we deducted from suppliers (TDS)"],
    ["Date", "Voucher", "Supplier", vds ? "BIN" : "TIN", "Bill", "Amount", vds ? "Mushak 6.6 issued" : ""],
    ...register.withheld.map((r) => [fromDbDate(r.date), r.voucher, r.party, r.taxId, r.document, r.amount, r.certificate]),
    ["Total", null, null, null, null, register.totals.withheld, null],
    [],
    [vds ? "VAT customers deducted from us" : "Income tax customers deducted from us (AIT)"],
    ["Date", "Voucher", "Customer", vds ? "BIN" : "TIN", "Invoice", "Amount", vds ? "Mushak 6.6 received" : ""],
    ...register.deducted.map((r) => [fromDbDate(r.date), r.voucher, r.party, r.taxId, r.document, r.amount, r.certificate]),
    ["Total", null, null, null, null, register.totals.deducted, null],
  ];
  return { name: `${vds ? "vds" : "income-tax"}-register-${period.from}-to-${period.to}`, rows };
}
