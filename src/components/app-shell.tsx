import { CompanyLogo } from "@/components/company-logo";
import { LangToggle } from "@/components/lang";
import { MobileNav } from "@/components/mobile-nav";
import { Sidebar } from "@/components/sidebar";
import { ThemeToggle } from "@/components/theme-toggle";
import { Topbar } from "@/components/topbar";
import { getT, isDark } from "@/lib/i18n-server";
import { ROLE_LABELS } from "@/lib/permissions";
import type { CurrentUser } from "@/lib/session";

export async function AppShell({ user, children }: { user: CurrentUser; children: React.ReactNode }) {
  const [{ t }, dark] = await Promise.all([getT(), isDark()]);
  const roleLabel = user.roles.map((role) => t(ROLE_LABELS[role])).join(", ") || t("No role yet");

  return (
    <div className="flex min-h-screen bg-canvas print:bg-white">
      <Sidebar userName={user.name} roleLabel={roleLabel} roles={user.roles} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-4 py-2.5 backdrop-blur md:hidden print:hidden">
          <CompanyLogo size={38} className="ring-1 ring-slate-200" />
          <div className="flex items-center gap-2">
            <ThemeToggle dark={dark} />
            <LangToggle />
            <MobileNav roles={user.roles} userName={user.name} roleLabel={roleLabel} />
          </div>
        </header>
        <Topbar roles={user.roles} dark={dark} />
        <main className="flex-1">
          <div className="mx-auto max-w-7xl px-4 py-6 sm:px-8 lg:py-8">{children}</div>
        </main>
      </div>
    </div>
  );
}
