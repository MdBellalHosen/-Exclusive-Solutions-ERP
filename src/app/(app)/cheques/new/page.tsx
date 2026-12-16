import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { requirePermission } from "@/lib/session";
import { NewChequeForm } from "./new-cheque-form";

export const metadata: Metadata = { title: "Record a cheque" };

export default async function NewChequePage() {
  await requirePermission("documents.draft");
  const [parties, banks] = await Promise.all([
    prisma.party.findMany({
      where: { companyId: DEFAULT_COMPANY_ID, active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.account.findMany({
      where: { companyId: DEFAULT_COMPANY_ID, isBank: true, isGroup: false, active: true },
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true },
    }),
  ]);
  return (
    <div className="space-y-6">
      <header>
        <Link href="/cheques" className="text-sm text-slate-600 underline">
          ← Cheque register
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">Record a cheque</h1>
        <p className="mt-1 text-sm text-slate-600">
          For a cheque not entered with a receipt or payment, such as a post-dated cheque handed over before the money is
          recorded. It does not post anything to the books.
        </p>
      </header>
      <NewChequeForm
        today={toBusinessDate()}
        parties={parties.map((p) => ({ id: p.id, label: p.name }))}
        banks={banks.map((b) => ({ id: b.id, label: `${b.code} ${b.name}` }))}
      />
    </div>
  );
}
