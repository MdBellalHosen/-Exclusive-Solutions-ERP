import { AppShell } from "@/components/app-shell";
import { requireUser } from "@/lib/session";

// Account pages need a signed-in user but not 2FA, so a user can turn 2FA on here.
export default async function AccountLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await requireUser({ allowMissingTwoFactor: true });
  return <AppShell user={user}>{children}</AppShell>;
}
