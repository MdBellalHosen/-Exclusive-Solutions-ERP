import { prisma } from "@/lib/db";
import type { RateOption } from "./supplier-form";

/** VDS and TDS codes for the supplier form, labelled with today's rate. */
export async function supplierRateOptions(companyId: string) {
  const rows = await prisma.taxRate.findMany({
    where: { companyId, kind: { in: ["VDS", "TDS"] } },
    orderBy: [{ code: "asc" }, { effectiveFrom: "desc" }],
  });
  const latest = new Map<string, (typeof rows)[number]>();
  for (const row of rows) if (!latest.has(row.code)) latest.set(row.code, row);
  const options = (kind: "VDS" | "TDS"): RateOption[] =>
    [...latest.values()]
      .filter((row) => row.kind === kind)
      .map((row) => ({ code: row.code, label: `${row.code} · ${row.name} (${Number(row.rate.toString())}%)` }));
  return { vdsRates: options("VDS"), tdsRates: options("TDS") };
}
