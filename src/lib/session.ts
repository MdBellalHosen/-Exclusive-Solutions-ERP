import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { auth } from "@/lib/auth";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { prisma } from "@/lib/db";
import { can, requiresTwoFactor, type Permission, type RoleName } from "@/lib/permissions";

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  twoFactorEnabled: boolean;
  roles: RoleName[];
};

/** The signed-in, active user with their roles in the company, or null. Cached per request. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      id: true,
      name: true,
      email: true,
      active: true,
      twoFactorEnabled: true,
      roles: { where: { companyId: DEFAULT_COMPANY_ID }, select: { role: true } },
    },
  });
  if (!user || !user.active) return null;

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    twoFactorEnabled: user.twoFactorEnabled,
    roles: user.roles.map(({ role }) => role),
  };
});

/**
 * Use in every page and server action that needs a signed-in user.
 * Admins and Accountants without 2FA are sent to set it up first; only the
 * security page itself passes `allowMissingTwoFactor`.
 */
/**
 * The signed-in user for a route handler (downloads, attachments), or null. Like requireUser, an
 * Admin or Accountant who has not set up two-step sign-in yet gets nothing until they do.
 */
export async function getRouteUser(): Promise<CurrentUser | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  if (requiresTwoFactor(user.roles) && !user.twoFactorEnabled) return null;
  return user;
}

export async function requireUser(
  options: { allowMissingTwoFactor?: boolean } = {},
): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!options.allowMissingTwoFactor && requiresTwoFactor(user.roles) && !user.twoFactorEnabled) {
    redirect("/settings/security?required=1");
  }
  return user;
}

/** Use in pages and server actions that need a specific permission. */
export async function requirePermission(permission: Permission): Promise<CurrentUser> {
  const user = await requireUser();
  if (!can(user.roles, permission)) redirect("/?denied=1");
  return user;
}
