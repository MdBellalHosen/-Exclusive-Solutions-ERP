/**
 * "Needs attention" on the dashboard: work waiting for this person or due soon. Covers the PRD's
 * reminders: retention due for release (AR-6), post-dated cheques due (BNK-2), approvals waiting,
 * recurring entries (VCH-8) and contract invoices, the monthly VAT return and month-end locking.
 */
import { toDbDate } from "../../lib/dates.ts";
import { formatTaka, fromPaisa, toPaisa } from "../../lib/money.ts";
import { can } from "../../lib/permissions.ts";
import { addDays } from "../../lib/report-periods.ts";
import { chequesDue } from "../banking/cheques.ts";
import { listClaims } from "../expenses/claims.ts";
import { dueRecurringCount, RECURRING_REFERENCE_PREFIX } from "../ledger/recurring.ts";
import type { Actor, Db } from "../ledger/types.ts";
import { dueRecurringInvoiceCount } from "../sales/recurring-invoices.ts";
import { retentionSchedule } from "../sales/reports.ts";

export type Reminder = { key: string; text: string; href: string; urgent: boolean };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export async function reminders(db: Db, companyId: string, today: string, actor: Actor): Promise<Reminder[]> {
  const out: Reminder[] = [];
  const poster = can(actor.roles, "documents.post");
  const drafter = can(actor.roles, "documents.draft");

  const [submitted, claims, recurringDue, recurringDrafts, invoicesDue, invoiceDrafts, cheques, retention, openPeriods] = await Promise.all([
    poster ? db.voucher.count({ where: { companyId, status: "SUBMITTED" } }) : Promise.resolve(0),
    can(actor.roles, "expenses.approve") || can(actor.roles, "expenses.reviewOwnProjects") ? listClaims(db, companyId, "review", actor) : Promise.resolve([]),
    drafter ? dueRecurringCount(db, companyId, today) : Promise.resolve(0),
    drafter ? db.voucher.count({ where: { companyId, status: "DRAFT", reference: { startsWith: RECURRING_REFERENCE_PREFIX } } }) : Promise.resolve(0),
    drafter ? dueRecurringInvoiceCount(db, companyId, today) : Promise.resolve(0),
    drafter ? db.invoice.count({ where: { companyId, status: "DRAFT", recurringInvoiceId: { not: null } } }) : Promise.resolve(0),
    can(actor.roles, "banking.view") ? chequesDue(db, companyId, today, 7) : Promise.resolve([]),
    can(actor.roles, "reports.view") ? retentionSchedule(db, companyId, addDays(today, 30)) : Promise.resolve(null),
    can(actor.roles, "periods.lock")
      ? db.fiscalPeriod.findMany({
          where: { companyId, status: "OPEN", endDate: { lt: toDbDate(addDays(today, -15)) }, monthlyBalances: { some: {} } },
          orderBy: { startDate: "asc" },
          select: { label: true },
        })
      : Promise.resolve([]),
  ]);

  if (submitted) out.push({ key: "submitted", text: `${plural(submitted, "voucher")} waiting for approval`, href: "/vouchers?status=SUBMITTED", urgent: false });
  if (claims.length) out.push({ key: "claims", text: `${plural(claims.length, "expense claim")} waiting for you`, href: "/expenses?view=review", urgent: false });
  if (recurringDue) out.push({ key: "recurring-due", text: `${plural(recurringDue, "recurring voucher")} due: make the drafts`, href: "/vouchers/recurring", urgent: false });
  if (recurringDrafts) out.push({ key: "recurring-drafts", text: `${plural(recurringDrafts, "recurring draft")} to check and post`, href: "/vouchers?status=DRAFT", urgent: false });
  if (invoicesDue) out.push({ key: "contracts-due", text: `${plural(invoicesDue, "contract")} to bill: make the draft invoices`, href: "/invoices/recurring", urgent: false });
  if (invoiceDrafts) out.push({ key: "contract-drafts", text: `${plural(invoiceDrafts, "contract invoice")} to check and post`, href: "/invoices?status=DRAFT", urgent: false });

  const overdue = cheques.filter((c) => c.state === "OVERDUE").length;
  if (cheques.length) {
    out.push({
      key: "cheques",
      text: `${plural(cheques.length, "cheque")} to deposit or clear this week${overdue ? `, ${overdue} past date` : ""}`,
      href: "/cheques",
      urgent: overdue > 0,
    });
  }

  if (retention) {
    const dueNow = retention.rows.filter((r) => r.dueDate !== null && r.dueDate <= today);
    const soon = retention.rows.filter((r) => r.dueDate !== null && r.dueDate > today);
    const sum = (rows: typeof retention.rows) => rows.reduce((s, r) => s + toPaisa(r.open), 0n);
    if (dueNow.length) out.push({ key: "retention", text: `${formatTaka(fromPaisa(sum(dueNow)))} retention due for release: ask the customers`, href: "/receivables", urgent: true });
    if (soon.length) out.push({ key: "retention-soon", text: `${formatTaka(fromPaisa(sum(soon)))} retention falls due within 30 days`, href: "/receivables", urgent: false });
  }

  // The Mushak 9.1 return for last month is due by the 15th.
  const day = Number(today.slice(8, 10));
  if (can(actor.roles, "reports.view") && day <= 15) {
    const [y, m] = [Number(today.slice(0, 4)), Number(today.slice(5, 7))];
    const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
    const label = new Date(`${prev}-01T00:00:00Z`).toLocaleString("en-GB", { month: "long", timeZone: "UTC" });
    out.push({ key: "vat", text: `VAT return (Mushak 9.1) for ${label} is due by the 15th`, href: `/tax?book=return&month=${prev}`, urgent: day >= 10 });
  }

  if (openPeriods.length) {
    out.push({ key: "periods", text: `Lock ${openPeriods.map((p) => p.label).join(", ")} once its books are closed`, href: "/settings/periods", urgent: false });
  }
  return out;
}
