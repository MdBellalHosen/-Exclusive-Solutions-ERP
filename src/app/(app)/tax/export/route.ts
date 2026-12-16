import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { canViewVouchers } from "@/lib/permissions";
import { getCurrentUser } from "@/lib/session";
import { toCsv } from "@/lib/vat-return";
import { TAX_BOOKS, taxBookRows, type TaxBook } from "@/modules/tax/export";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** A tax book as CSV, which Excel opens directly. */
export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return new Response("Sign in first.", { status: 401 });
  if (!canViewVouchers(user.roles)) return new Response("Not allowed.", { status: 403 });
  const params = new URL(request.url).searchParams;
  const book = params.get("book") ?? "";
  if (!(TAX_BOOKS as readonly string[]).includes(book)) return new Response("Unknown book.", { status: 400 });
  const today = toBusinessDate();
  const month = /^\d{4}-\d{2}$/.test(params.get("month") ?? "") ? params.get("month")! : today.slice(0, 7);
  const from = ISO.test(params.get("from") ?? "") ? params.get("from")! : `${today.slice(0, 7)}-01`;
  const to = ISO.test(params.get("to") ?? "") ? params.get("to")! : today;
  if (from > to) return new Response("The start date is after the end date.", { status: 400 });

  const { name, rows } = await taxBookRows(prisma, DEFAULT_COMPANY_ID, book as TaxBook, { month, from, to });
  return new Response(toCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
