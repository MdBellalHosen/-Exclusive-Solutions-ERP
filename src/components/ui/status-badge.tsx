import { VOUCHER_STATUS_LABELS } from "@/lib/labels";

const STYLES: Record<string, string> = {
  DRAFT: "bg-slate-100 text-slate-700",
  SUBMITTED: "bg-amber-100 text-amber-800",
  POSTED: "bg-green-100 text-green-800",
  CANCELLED: "bg-red-50 text-red-700",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${STYLES[status] ?? STYLES.DRAFT}`}
    >
      {VOUCHER_STATUS_LABELS[status] ?? status}
    </span>
  );
}
