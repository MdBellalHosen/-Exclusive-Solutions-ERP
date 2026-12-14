import { prisma } from "@/lib/db";
import { fromPaisa, toPaisa } from "@/lib/money";
import { creditedByInvoiceLine } from "@/modules/sales/credit-notes";
import type { CreditableRow } from "./credit-note-form";

/** A posted invoice's lines with what posted credit notes have left on each. */
export async function loadCreditableInvoice(companyId: string, invoiceId: string) {
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, companyId },
    include: {
      customer: { select: { name: true } },
      lines: { orderBy: { lineNo: "asc" }, include: { vatRate: { select: { rate: true } } } },
    },
  });
  if (!invoice) return null;
  const credited = await creditedByInvoiceLine(prisma, invoice.id);

  const rows: CreditableRow[] = invoice.lines.map((line) => {
    const before = credited.get(line.id);
    const net = toPaisa(line.lineTotal.toString()) - toPaisa(line.vatAmount.toString());
    const quantityLeft = Number(line.quantity.toString()) - Number(before?.quantity ?? "0");
    return {
      invoiceLineId: line.id,
      lineNo: line.lineNo,
      description: line.description,
      unit: line.unit ?? "",
      quantityLeft: String(Math.round(quantityLeft * 1000) / 1000),
      netLeft: fromPaisa(net - toPaisa(before?.amount ?? "0")),
      vatRate: line.vatRate?.rate.toString() ?? null,
    };
  });
  return { invoice, rows };
}
