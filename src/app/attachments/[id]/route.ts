import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { can, canViewVouchers } from "@/lib/permissions";
import { getRouteUser } from "@/lib/session";

/** Serves a stored receipt or document to someone allowed to see what it belongs to. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getRouteUser();
  if (!user) return new Response("Sign in first, with two-step sign-in if your role needs it.", { status: 401 });
  const { id } = await params;
  const file = await prisma.attachment.findFirst({ where: { id, companyId: DEFAULT_COMPANY_ID } });
  if (!file?.data) return new Response("Not found.", { status: 404 });

  let allowed = file.uploadedById === user.id || canViewVouchers(user.roles) || can(user.roles, "expenses.approve");
  if (!allowed && file.ownerType === "expense_claim") {
    const claim = await prisma.expenseClaim.findFirst({ where: { id: file.ownerId }, select: { project: { select: { managerId: true } } } });
    allowed = claim?.project?.managerId === user.id;
  }
  if (!allowed) return new Response("Not allowed.", { status: 403 });

  return new Response(new Uint8Array(file.data), {
    headers: {
      "Content-Type": file.mimeType,
      "Content-Length": String(file.sizeBytes),
      "Content-Disposition": `inline; filename="${file.fileName.replace(/"/g, "")}"`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
