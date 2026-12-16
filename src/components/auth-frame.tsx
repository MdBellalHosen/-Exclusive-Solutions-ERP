import { ShieldCheck } from "lucide-react";
import { BrandSwoosh } from "@/components/brand-swoosh";
import { CompanyLogo } from "@/components/company-logo";

/**
 * The sign-in pages: on wide screens a navy brand panel with the logo and its motto sits beside
 * the form; on phones the logo sits above it.
 */
export function AuthFrame({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen bg-canvas">
      <section aria-hidden="true" className="brand-panel relative hidden flex-1 flex-col justify-between overflow-hidden p-12 text-white lg:flex">
        <div className="pointer-events-none absolute -top-24 -left-24 size-72 rounded-full bg-amber-400/12 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <CompanyLogo size={44} className="ring-2 ring-white/20" />
          <span className="font-display text-base font-bold tracking-tight">Exclusive Solutions Ltd.</span>
        </div>

        <div className="relative max-w-lg">
          <CompanyLogo size={168} className="shadow-2xl shadow-black/40 ring-4 ring-white/15" />
          <p className="mt-10 font-display text-4xl leading-tight font-bold tracking-tight">
            Powering <span className="text-green-400">Green.</span>
            <br />
            Building <span className="text-amber-400">Tomorrow.</span>
          </p>
          <p className="mt-4 max-w-md text-base text-brand-100/80">
            Accounts, projects and VAT for every solar job, in one set of books.
          </p>
        </div>

        <p className="relative flex items-center gap-2 text-sm text-brand-200/80">
          <ShieldCheck aria-hidden="true" className="size-4 text-green-400" />
          Private to Exclusive Solutions staff. Sign-ins are protected with two-factor codes.
        </p>
        <BrandSwoosh className="pointer-events-none absolute inset-x-0 bottom-0 h-24 w-full opacity-40" />
      </section>

      <div className="relative flex flex-1 flex-col items-center justify-center px-4 py-12 lg:max-w-xl lg:bg-white lg:shadow-[-20px_0_60px_-30px_rgb(0_34_84/0.35)]">
        <div className="w-full max-w-sm">
          <div className="mb-8 text-center lg:hidden">
            <CompanyLogo size={96} className="mx-auto shadow-lg shadow-brand-900/15 ring-1 ring-slate-200" />
            <p className="mt-4 font-display text-lg font-bold text-brand-800">Exclusive Solutions Ltd.</p>
          </div>
          <div className="rounded-2xl bg-white p-7 shadow-xl shadow-brand-900/8 ring-1 ring-slate-200 lg:p-0 lg:ring-0 lg:shadow-none">
            <h1 className="text-2xl font-bold">{title}</h1>
            <p className="mt-1.5 text-sm text-slate-600">{intro}</p>
            {children}
          </div>
          <p className="mt-10 text-center text-xs text-slate-400">© Exclusive Solutions Ltd. · Dhaka</p>
        </div>
      </div>
    </main>
  );
}
