import { CompanyLogo } from "@/components/company-logo";
import { MobileNav } from "@/components/mobile-nav";
import { Sidebar } from "@/components/sidebar";
import { ROLE_LABELS } from "@/lib/permissions";
import type { CurrentUser } from "@/lib/session";

export function AppShell({ user, children }: { user: CurrentUser; children: React.ReactNode }) {
  const roleLabel = user.roles.map((role) => ROLE_LABELS[role]).join(", ") || "No role yet";

  return (
    <div className="flex min-h-screen">
      <Sidebar userName={user.name} roleLabel={roleLabel} roles={user.roles} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 md:hidden print:hidden">
          <div className="flex min-w-0 items-center gap-3">
            <CompanyLogo size={36} className="ring-1 ring-slate-200" />
            <div className="min-w-0">
              <p className="text-sm font-semibold">Exclusive Solutions ERP</p>
              <p className="truncate text-xs text-slate-500">
                {user.name} · {roleLabel}
              </p>
            </div>
          </div>
          <MobileNav roles={user.roles} />
        </header>
        <main className="flex-1">
          <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">{children}</div>
        </main>
      </div>
    </div>
  );
}
