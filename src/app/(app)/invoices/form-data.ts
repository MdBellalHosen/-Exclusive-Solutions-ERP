import { prisma } from "@/lib/db";
import { toDbDate } from "@/lib/dates";
import { toBusinessDate } from "@/lib/fiscal-year";

export type InvoiceFormOptions = {
  customers: { id: string; label: string }[];
  projects: { id: string; label: string; customerId: string | null }[];
  vatRates: { id: string; label: string; rate: string }[];
  incomeAccounts: { id: string; label: string; code: string }[];
};

export async function loadInvoiceFormOptions(companyId: string): Promise<InvoiceFormOptions> {
  const today = toDbDate(toBusinessDate());
  const [customers, projects, vatRates, incomeAccounts] = await Promise.all([
    prisma.party.findMany({
      where: { companyId, isCustomer: true, active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.project.findMany({
      where: { companyId, status: { notIn: ["CLOSED", "CANCELLED"] } },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, customerId: true },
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
      where: { companyId, type: "INCOME", isGroup: false, active: true },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true },
    }),
  ]);

  return {
    customers: customers.map((c) => ({ id: c.id, label: c.name })),
    projects: projects.map((p) => ({ id: p.id, label: `${p.code} ${p.name}`, customerId: p.customerId })),
    vatRates: vatRates.map((r) => ({ id: r.id, label: r.name, rate: r.rate.toString() })),
    incomeAccounts: incomeAccounts.map((a) => ({ id: a.id, code: a.code, label: `${a.code} ${a.name}` })),
  };
}
