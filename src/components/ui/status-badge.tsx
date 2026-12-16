import { VOUCHER_STATUS_LABELS } from "@/lib/labels";

/** Draft is grey, waiting is the logo's sun, posted is its leaf. */
const STYLES: Record<string, string> = {
  DRAFT: "bg-slate-50 text-slate-700 ring-slate-300",
  SUBMITTED: "bg-amber-50 text-amber-800 ring-amber-300",
  POSTED: "bg-green-50 text-green-800 ring-green-300",
  CANCELLED: "bg-red-50 text-red-700 ring-red-200",
};

const DOT: Record<string, string> = {
  DRAFT: "bg-slate-400",
  SUBMITTED: "bg-amber-500",
  POSTED: "bg-green-600",
  CANCELLED: "bg-red-500",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${STYLES[status] ?? STYLES.DRAFT}`}
    >
      <span aria-hidden="true" className={`size-1.5 rounded-full ${DOT[status] ?? DOT.DRAFT}`} />
      {VOUCHER_STATUS_LABELS[status] ?? status}
    </span>
  );
}
