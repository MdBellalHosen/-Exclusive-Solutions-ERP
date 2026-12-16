import { timingSafeEqual } from "node:crypto";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { toBusinessDate } from "@/lib/fiscal-year";
import { checkBooks } from "@/modules/ledger/integrity";
import { generateDueVouchers } from "@/modules/ledger/recurring";
import { generateDueInvoices } from "@/modules/sales/recurring-invoices";

/**
 * Nightly books health check (PRD "Correctness"). Vercel Cron calls it with
 * `Authorization: Bearer $CRON_SECRET`; on a VPS, cron can call it with curl.
 * Emails every active Admin when something is wrong. Also makes the drafts of recurring vouchers and
 * recurring invoices that are due.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const given = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const [givenBytes, expectedBytes] = [Buffer.from(given), Buffer.from(expected)];
  if (!secret || givenBytes.length !== expectedBytes.length || !timingSafeEqual(givenBytes, expectedBytes)) {
    return new Response("Not allowed.", { status: 401 });
  }

  const today = toBusinessDate();
  const recurring = await generateDueVouchers(prisma, DEFAULT_COMPANY_ID, today);
  const contracts = await generateDueInvoices(prisma, DEFAULT_COMPANY_ID, today);
  const result = await checkBooks(prisma, DEFAULT_COMPANY_ID);
  let email = null;
  if (!result.healthy) {
    const admins = await prisma.user.findMany({
      where: { active: true, roles: { some: { companyId: DEFAULT_COMPANY_ID, role: "ADMIN" } } },
      select: { email: true },
    });
    email = await sendEmail({
      to: admins.map((a) => a.email),
      subject: `Exclusive Solutions ERP: ${result.problems.length} problem${result.problems.length === 1 ? "" : "s"} in the books`,
      text: [
        "The nightly check of the books found:",
        "",
        ...result.problems.slice(0, 50).map((p) => `- ${p.message}`),
        ...(result.problems.length > 50 ? [`…and ${result.problems.length - 50} more.`] : []),
        "",
        "Open Settings → Books health in the ERP to see them all. Nothing has been changed.",
      ].join("\n"),
    });
  }
  return Response.json({
    healthy: result.healthy,
    problems: result.problems.length,
    vouchers: result.vouchers,
    email,
    recurring: { created: recurring.created.length, failed: recurring.failed },
    recurringInvoices: { created: contracts.created.length, failed: contracts.failed },
  });
}
