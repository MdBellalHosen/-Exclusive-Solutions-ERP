import { CompanyLogo } from "@/components/company-logo";
import { MobileNav } from "@/components/mobile-nav";
import { Sidebar } from "@/components/sidebar";
import { ROLE_LABELS } from "@/lib/permissions";
import type { CurrentUser } from "@/lib/session";

export function AppShell({ user, children }: { user: CurrentUser; children: React.ReactNode }) {
  const roleLabel = user.roles.map((role) => ROLE_LABELS[role]).join(", ") || "No role yet";

  return (
    <div className="flex min-h-screen bg-canvas print:bg-white">
      <Sidebar userName={user.name} roleLabel={roleLabel} roles={user.roles} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="brand-panel sticky top-0 z-30 flex items-center justify-between gap-3 px-4 py-2.5 shadow-lg shadow-brand-900/20 md:hidden print:hidden">
          <div className="flex min-w-0 items-center gap-3">
            <CompanyLogo size={36} className="ring-2 ring-white/20" />
            <div className="min-w-0 leading-tight">
              <p className="font-display text-sm font-bold text-white">Exclusive Solutions</p>
              <p className="truncate text-xs text-brand-200">
                {user.name} · {roleLabel}
              </p>
            </div>
          </div>
          <MobileNav roles={user.roles} userName={user.name} roleLabel={roleLabel} />
        </header>
        <main className="flex-1">
          <div className="mx-auto max-w-7xl px-4 py-8 sm:px-8 lg:py-10">{children}</div>
        </main>
      </div>
    </div>
  );
}
