import { formatTaka } from "@/lib/money";

/** Positive: the employee holds the company's money. Negative: the company owes them. */
export function AdvanceText({ value }: { value: string }) {
  if (/^-?0(\.0+)?$/.test(value)) return <span className="text-slate-400">—</span>;
  if (!value.startsWith("-")) return <span>{formatTaka(value)} held</span>;
  return <span className="text-amber-800">{formatTaka(value.slice(1))} owed to them</span>;
}
