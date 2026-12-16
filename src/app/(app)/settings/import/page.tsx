import type { Metadata } from "next";
import Link from "next/link";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { fromDbDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { can } from "@/lib/permissions";
import { requirePermission } from "@/lib/session";
import { OPENING_BALANCES_REFERENCE } from "@/modules/ledger/vouchers";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Import from a spreadsheet" };

export default async function ImportPage() {
  const user = await requirePermission("documents.draft");
  const journal = await prisma.voucher.findFirst({
    where: { companyId: DEFAULT_COMPANY_ID, reference: OPENING_BALANCES_REFERENCE, status: "POSTED", reversedBy: { is: null } },
    select: { date: true },
  });
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-semibold">Import from a spreadsheet</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          Bring lists over from Excel or Tally at go-live, in this order: customers, suppliers and employees, then the unpaid invoices
          and bills. Check the file first; nothing is saved until you import. Advances and account balances are entered on the{" "}
          <Link href="/settings/opening-balances" className="underline">
            Opening balances
          </Link>{" "}
          page.
        </p>
      </header>
      <ImportForm goLiveDate={journal ? fromDbDate(journal.date) : toBusinessDate()} canOpen={can(user.roles, "documents.post")} />
    </div>
  );
}
