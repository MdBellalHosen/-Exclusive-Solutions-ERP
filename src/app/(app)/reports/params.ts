import { toBusinessDate } from "@/lib/fiscal-year";
import { yearStart } from "@/modules/reports/statements";

export type ReportSearch = {
  from?: string;
  to?: string;
  asOf?: string;
  compareAsOf?: string;
  project?: string;
  party?: string;
  account?: string;
  type?: string;
  compare?: string;
};

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const date = (value: string | undefined) => (value && ISO.test(value) ? value : null);

/** Report filters from the address bar, with year-to-date defaults. */
export function readParams(search: ReportSearch) {
  const today = toBusinessDate();
  let from = date(search.from) ?? yearStart(today);
  let to = date(search.to) ?? today;
  if (from > to) [from, to] = [to, from];
  return {
    today,
    from,
    to,
    asOf: date(search.asOf) ?? today,
    compareAsOf: date(search.compareAsOf),
    projectId: search.project?.trim() || null,
    partyId: search.party?.trim() || null,
    accountId: search.account?.trim() || null,
    type: search.type?.trim() || null,
    compare: search.compare === "1",
  };
}

export type ReportParams = ReturnType<typeof readParams>;

/** The same filters as a query string, for the download link. */
export function queryString(report: string, params: Record<string, string | null | boolean | undefined>) {
  const q = new URLSearchParams({ report });
  for (const [key, value] of Object.entries(params)) {
    if (value === true) q.set(key, "1");
    else if (typeof value === "string" && value) q.set(key, value);
  }
  return q.toString();
}
