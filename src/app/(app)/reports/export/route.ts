import type { VoucherType } from "@prisma/client";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { canViewVouchers } from "@/lib/permissions";
import { readFormat, spreadsheetResponse } from "@/lib/spreadsheet-download";
import { getRouteUser } from "@/lib/session";
import { isLedgerError } from "@/modules/ledger/errors";
import { REPORTS, reportRows, type ReportName } from "@/modules/reports/export";
import { readParams } from "../params";

const TYPES = ["PAYMENT", "RECEIPT", "JOURNAL", "CONTRA", "SALES", "PURCHASE", "CREDIT_NOTE", "DEBIT_NOTE"];

const SHEETS: Record<ReportName, string> = {
  "trial-balance": "Trial balance",
  "profit-and-loss": "Profit and loss",
  "balance-sheet": "Balance sheet",
  "cash-flow": "Cash flow",
  "general-ledger": "General ledger",
  "day-book": "Day book",
  expenses: "Expenses",
};

/** A report as an Excel workbook (format=xlsx) or CSV. */
export async function GET(request: Request) {
  const user = await getRouteUser();
  if (!user) return new Response("Sign in first, with two-step sign-in if your role needs it.", { status: 401 });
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
    return spreadsheetResponse(rows, name, SHEETS[report as ReportName], readFormat(search.format));
  } catch (error) {
    if (isLedgerError(error)) return new Response(error.message, { status: 400 });
    throw error;
  }
}
