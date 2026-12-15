import { prisma } from "@/lib/db";
import { toDbDate } from "@/lib/dates";
import { toBusinessDate } from "@/lib/fiscal-year";
import { importBillOptions } from "@/modules/purchases/bills";

export type BillFormOptions = {
  suppliers: { id: string; label: string; currency: string; isForeign: boolean; hasBin: boolean }[];
  projects: { id: string; label: string }[];
  vatRates: { id: string; label: string; rate: string }[];
  accounts: { id: string; label: string; code: string }[];
  imports: { id: string; label: string; projectId: string | null }[];
};

export async function loadBillFormOptions(companyId: string): Promise<BillFormOptions> {
  const today = toDbDate(toBusinessDate());
  const [suppliers, projects, vatRates, accounts, imports] = await Promise.all([
    prisma.party.findMany({
      where: { companyId, isSupplier: true, active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, currency: true, isForeign: true, bin: true },
    }),
    prisma.project.findMany({
      where: { companyId, status: { notIn: ["CLOSED", "CANCELLED"] } },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true },
    }),
    prisma.taxRate.findMany({
      where: {
        companyId,
        kind: "VAT",
        active: true,
        effectiveFrom: { lte: today },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }],
      },
      orderBy: { rate: "desc" },
      select: { id: true, name: true, rate: true },
    }),
    prisma.account.findMany({
      where: {
        companyId,
        isGroup: false,
        active: true,
        OR: [
          { type: "EXPENSE" },
          { type: "ASSET", isCash: false, isBank: false, isMobileWallet: false, isReceivable: false, isTax: false },
        ],
      },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true },
    }),
    importBillOptions(prisma, companyId),
  ]);
  return {
    suppliers: suppliers.map((s) => ({
      id: s.id,
      label: s.isForeign ? `${s.name} (${s.currency})` : s.name,
      currency: s.currency,
      isForeign: s.isForeign,
      hasBin: Boolean(s.bin),
    })),
    projects: projects.map((p) => ({ id: p.id, label: `${p.code} ${p.name}` })),
    vatRates: vatRates.map((r) => ({ id: r.id, label: r.name, rate: r.rate.toString() })),
    accounts: accounts.map((a) => ({ id: a.id, code: a.code, label: `${a.code} ${a.name}` })),
    imports,
  };
}
