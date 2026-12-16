const STYLES: Record<string, string> = {
  SUBMITTED: "bg-amber-100 text-amber-800",
  APPROVED: "bg-blue-100 text-blue-800",
  PAID: "bg-green-100 text-green-800",
  REJECTED: "bg-red-50 text-red-700",
  DRAFT: "bg-slate-100 text-slate-700",
};

/** What a claim is waiting for, in words a field engineer understands. */
export function claimStatusLabel(status: string, managerApproved: boolean, needsManager: boolean): string {
  if (status === "SUBMITTED") return needsManager && !managerApproved ? "With project manager" : "With accounts";
  if (status === "APPROVED") return "With Admin";
  if (status === "PAID") return "Approved";
  if (status === "REJECTED") return "Rejected";
  return "Draft";
}

export function ClaimStatus({ status, label }: { status: string; label: string }) {
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ring-current/20 ${STYLES[status] ?? STYLES.DRAFT}`}>{label}</span>;
}
