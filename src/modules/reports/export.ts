/** The reports as spreadsheet rows, for the CSV download. */
import type { VoucherType } from "@prisma/client";
import { fromDbDate } from "../../lib/dates.ts";
import type { Db } from "../ledger/types.ts";
import {
  balanceSheet,
  cashFlow,
  dayBook,
  expensesByCategory,
  generalLedger,
  profitAndLoss,
  trialBalanceReport,
  type StatementGroup,
} from "./statements.ts";

export const REPORTS = ["trial-balance", "profit-and-loss", "balance-sheet", "cash-flow", "general-ledger", "day-book", "expenses"] as const;
export type ReportName = (typeof REPORTS)[number];

type Cell = string | number | null;
type Rows = Cell[][];

export type ReportQuery = {
  from: string;
  to: string;
  asOf: string;
  compareAsOf: string | null;
  projectId: string | null;
  partyId: string | null;
  accountId: string | null;
  type: VoucherType | null;
  compare: boolean;
};

function groupRows(groups: StatementGroup[], compare: boolean): Rows {
  const rows: Rows = [];
  for (const g of groups) {
    rows.push([g.name]);
    for (const l of g.lines) rows.push([l.code, l.name, l.amount, ...(compare ? [l.previous] : [])]);
    rows.push([null, `Total ${g.name.toLowerCase()}`, g.total, ...(compare ? [g.previous] : [])]);
  }
  return rows;
}

export async function reportRows(db: Db, companyId: string, report: ReportName, q: ReportQuery): Promise<{ name: string; rows: Rows }> {
  const filters = { projectId: q.projectId, partyId: q.partyId };
  const span = `${q.from}-to-${q.to}`;
  switch (report) {
    case "trial-balance": {
      const tb = await trialBalanceReport(db, companyId, q, filters);
      return {
        name: `trial-balance-${span}`,
        rows: [
          ["Code", "Account", "Type", "Opening", "Debit", "Credit", "Closing"],
          ...tb.rows.map((r) => [r.code, r.name, r.type, r.opening, r.debit, r.credit, r.closing]),
          [null, "Total", null, null, tb.totals.debit, tb.totals.credit, null],
        ],
      };
    }
    case "profit-and-loss": {
      const pl = await profitAndLoss(db, companyId, q, { ...filters, compare: q.compare });
      const c = Boolean(pl.previousPeriod);
      const head = ["Code", "Account", `${q.from} to ${q.to}`, ...(pl.previousPeriod ? [`${pl.previousPeriod.from} to ${pl.previousPeriod.to}`] : [])];
      const total = (label: string, v: { amount: string; previous: string | null }): Cell[] => [null, label, v.amount, ...(c ? [v.previous] : [])];
      return {
        name: `profit-and-loss-${span}`,
        rows: [
          head,
          ...groupRows(pl.income.groups, c),
          total("Total income", pl.income),
          ...groupRows(pl.directCosts.groups, c),
          total("Total direct costs", pl.directCosts),
          total("Gross profit", pl.grossProfit),
          ...groupRows(pl.operatingExpenses.groups, c),
          total("Total operating expenses", pl.operatingExpenses),
          total("Net profit before tax", pl.netProfit),
        ],
      };
    }
    case "balance-sheet": {
      const bs = await balanceSheet(db, companyId, q.asOf, q.compareAsOf);
      const c = Boolean(bs.compareAsOf);
      const total = (label: string, v: { amount: string; previous: string | null }): Cell[] => [null, label, v.amount, ...(c ? [v.previous] : [])];
      return {
        name: `balance-sheet-${q.asOf}`,
        rows: [
          ["Code", "Account", q.asOf, ...(bs.compareAsOf ? [bs.compareAsOf] : [])],
          ...groupRows(bs.assets.groups, c),
          total("Total assets", bs.assets),
          ...groupRows(bs.liabilities.groups, c),
          total("Total liabilities", bs.liabilities),
          ...groupRows(bs.equity.groups, c),
          total("Profit of earlier years, not yet closed", bs.equity.profitEarlierYears),
          total(`Profit for ${bs.equity.fiscalYear} to date`, bs.equity.profitThisYear),
          total("Total equity", bs.equity),
          total("Liabilities and equity", bs.liabilitiesAndEquity),
        ],
      };
    }
    case "cash-flow": {
      const cf = await cashFlow(db, companyId, q);
      const rows: Rows = [["Item", "Amount"], ["Opening cash, bank and wallets", cf.openingCash]];
      for (const s of cf.sections) {
        rows.push([`${s.section.charAt(0)}${s.section.slice(1).toLowerCase()} activities`]);
        for (const l of s.lines) rows.push([l.label, l.amount]);
        rows.push([`Net cash from ${s.section.toLowerCase()} activities`, s.total]);
      }
      rows.push(["Net change in cash", cf.netChange], ["Closing cash, bank and wallets", cf.closingCash]);
      return { name: `cash-flow-${span}`, rows };
    }
    case "general-ledger": {
      if (!q.accountId) return { name: "general-ledger", rows: [["Choose an account."]] };
      const gl = await generalLedger(db, companyId, q.accountId, q, filters);
      return {
        name: `ledger-${gl.account.code}-${span}`,
        rows: [
          [`${gl.account.code} ${gl.account.name}`],
          ["Date", "Voucher", "Type", "Details", "Party", "Project", "Debit", "Credit", "Balance"],
          [q.from, null, null, "Opening balance", null, null, null, null, gl.opening],
          ...gl.lines.map((l) => [fromDbDate(l.date), l.number, l.type, l.narration, l.party, l.project, l.debit, l.credit, l.balance]),
          [q.to, null, null, "Closing balance", null, null, gl.totals.debit, gl.totals.credit, gl.closing],
        ],
      };
    }
    case "day-book": {
      const book = await dayBook(db, companyId, q, q.type);
      const rows: Rows = [["Date", "Voucher", "Type", "Narration", "Account", "Party", "Debit", "Credit"]];
      for (const v of book.rows) {
        for (const l of v.lines) rows.push([fromDbDate(v.date), v.number, v.type, v.narration, l.account, l.party, l.debit, l.credit]);
      }
      rows.push([null, null, null, null, "Total", null, book.total, book.total]);
      return { name: `day-book-${span}`, rows };
    }
    case "expenses": {
      const r = await expensesByCategory(db, companyId, q, { ...filters, compare: q.compare });
      const c = Boolean(r.previousPeriod);
      const rows: Rows = [["Code", "Account", `${q.from} to ${q.to}`, "Share %", ...(c ? ["Period before", "Change %"] : [])]];
      for (const g of r.groups) {
        rows.push([null, g.name, g.total, g.share, ...(c ? [g.previous, null] : [])]);
        for (const l of g.lines) rows.push([l.code, l.name, l.amount, l.share, ...(c ? [l.previous, l.change?.percent ?? null] : [])]);
      }
      rows.push([null, "Total", r.total, "100", ...(c ? [r.previous, r.change?.percent ?? null] : [])]);
      return { name: `expenses-by-category-${span}`, rows };
    }
  }
}
