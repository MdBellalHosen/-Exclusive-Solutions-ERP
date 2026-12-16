import type { VoucherType } from "@prisma/client";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { toCsv } from "@/lib/csv";
import { prisma } from "@/lib/db";
import { canViewVouchers } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { isLedgerError } from "@/modules/ledger/errors";
import { REPORTS, reportRows, type ReportName } from "@/modules/reports/export";
import { readParams } from "../params";

const TYPES = ["PAYMENT", "RECEIPT", "JOURNAL", "CONTRA", "SALES", "PURCHASE", "CREDIT_NOTE", "DEBIT_NOTE"];

/** A report as CSV, which Excel opens directly. */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  if (!canViewVouchers(user.roles)) return new Response("Not allowed.", { status: 403 });
  const search = Object.fromEntries(new URL(request.url).searchParams);
  const report = search.report ?? "";
  if (!(REPORTS as readonly string[]).includes(report)) return new Response("Unknown report.", { status: 400 });
  const p = readParams(search);
  try {
    const { name, rows } = await reportRows(prisma, DEFAULT_COMPANY_ID, report as ReportName, {
      ...p,
      type: p.type && TYPES.includes(p.type) ? (p.type as VoucherType) : null,
    });
    return new Response(toCsv(rows), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name.replace(/[^\w.-]/g, "_")}.csv"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    if (isLedgerError(error)) return new Response(error.message, { status: 400 });
    throw error;
  }
}
