import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { requiresTwoFactor } from "@/lib/permissions";
import { requireUser } from "@/lib/session";

// Every page here needs a signed-in user; Admins and Accountants also need 2FA on.
export default async function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await requireUser();
  if (requiresTwoFactor(user.roles) && !user.twoFactorEnabled) {
    redirect("/settings/security?required=1");
  }

  return <AppShell user={user}>{children}</AppShell>;
}
