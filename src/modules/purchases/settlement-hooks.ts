/**
 * Checks and records that run inside voucher posting for payments that settle bills.
 * Kept here, apart from the ledger core, because they are about payables.
 */
import { fromPaisa, toPaisa } from "../../lib/money.ts";
import { LedgerError } from "../ledger/errors.ts";
import type { Tx } from "../ledger/types.ts";

const paisa = (value: { toString(): string } | null | undefined) => toPaisa(value?.toString() ?? "0");

/**
 * Refuses a payment that would settle more of a bill than is still owed, counting only
 * payments already posted. Two drafts for the same bill cannot both go through.
 */
export async function checkBillSettlements(tx: Tx, voucherId: string): Promise<void> {
  const mine = await tx.allocation.findMany({ where: { voucherId, billId: { not: null } } });
  if (mine.length === 0) return;

  const billIds = [...new Set(mine.map((a) => a.billId as string))];
  const [bills, posted] = await Promise.all([
    tx.bill.findMany({ where: { id: { in: billIds } } }),
    tx.allocation.groupBy({
      by: ["billId"],
      where: { billId: { in: billIds }, voucherId: { not: voucherId }, voucher: { status: "POSTED" } },
      _sum: { amount: true, foreignAmount: true },
    }),
  ]);

  for (const bill of bills) {
    if (bill.status !== "POSTED") throw new LedgerError("INVALID_STATUS", `${bill.number} is not a posted bill.`);
    const before = posted.find((row) => row.billId === bill.id)?._sum;
    const now = mine.filter((a) => a.billId === bill.id);
    if (bill.currency !== "BDT") {
      const owed = paisa(bill.foreignTotal) - paisa(before?.foreignAmount);
      const paying = now.reduce((sum, a) => sum + paisa(a.foreignAmount), 0n);
      if (paying > owed) {
        throw new LedgerError(
          "INVALID_INPUT",
          `${bill.number} has only ${bill.currency} ${fromPaisa(owed > 0n ? owed : 0n)} left to pay.`,
        );
      }
    } else {
      const owed = paisa(bill.total) - paisa(before?.amount);
      const paying = now.reduce((sum, a) => sum + paisa(a.amount), 0n);
      if (paying > owed) {
        throw new LedgerError("INVALID_INPUT", `${bill.number} has only ${fromPaisa(owed > 0n ? owed : 0n)} left to pay.`);
      }
    }
  }
}

/** Issues the Mushak 6.6 certificate for VAT withheld by a payment, numbered per fiscal year. */
export async function issueVdsCertificate(
  tx: Tx,
  voucher: { id: string; companyId: string; fiscalYearId: string; date: Date },
  fiscalYearCode: string,
): Promise<void> {
  const withheld = await tx.allocation.findMany({
    where: { voucherId: voucher.id, billId: { not: null }, vdsAmount: { gt: 0 } },
    include: { bill: { select: { supplierId: true } } },
  });
  if (withheld.length === 0) return;
  const amount = withheld.reduce((sum, a) => sum + paisa(a.vdsAmount), 0n);
  const supplierId = withheld[0].bill?.supplierId;
  if (!supplierId || withheld.some((a) => a.bill?.supplierId !== supplierId)) {
    throw new LedgerError("INVALID_INPUT", "One payment can withhold VAT for one supplier only.");
  }

  const last = await tx.vdsCertificate.aggregate({
    where: { companyId: voucher.companyId, fiscalYearId: voucher.fiscalYearId },
    _max: { sequence: true },
  });
  const sequence = (last._max.sequence ?? 0) + 1;
  await tx.vdsCertificate.create({
    data: {
      companyId: voucher.companyId,
      fiscalYearId: voucher.fiscalYearId,
      sequence,
      number: `VDS-${fiscalYearCode}-${String(sequence).padStart(5, "0")}`,
      voucherId: voucher.id,
      supplierId,
      date: voucher.date,
      amount: fromPaisa(amount),
    },
  });
}
