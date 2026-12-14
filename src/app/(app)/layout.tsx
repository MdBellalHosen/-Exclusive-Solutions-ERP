import { AppShell } from "@/components/app-shell";
import { requireUser } from "@/lib/session";

// Every page here needs a signed-in user; Admins and Accountants also need 2FA on.
export default async function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const user = await requireUser();
  return <AppShell user={user}>{children}</AppShell>;
}
