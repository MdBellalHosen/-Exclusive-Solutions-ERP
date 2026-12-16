import { redirect } from "next/navigation";
import { canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";

/** Reports are for everyone who works with the books, auditors included. */
export async function requireReportReader() {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  return user;
}
