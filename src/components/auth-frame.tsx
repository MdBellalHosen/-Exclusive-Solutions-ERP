import { BrandSwoosh } from "@/components/brand-swoosh";
import { CompanyLogo } from "@/components/company-logo";

/** The white sign-in pages: the logo, a short form, and the logo's sweeps along the bottom. */
export function AuthFrame({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-white px-4 pt-10 pb-40">
      <div className="relative z-10 w-full max-w-sm">
        <CompanyLogo size={112} className="mx-auto shadow-lg shadow-brand-900/10 ring-1 ring-slate-200" />
        <p className="mt-5 text-center font-display text-lg font-bold text-brand-800">Exclusive Solutions Ltd.</p>
        <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
          <h1 className="text-xl font-semibold">{title}</h1>
          <p className="mt-1 text-sm text-slate-600">{intro}</p>
          {children}
        </div>
      </div>
      <BrandSwoosh className="pointer-events-none absolute inset-x-0 bottom-0 h-32 w-full" />
    </main>
  );
}
