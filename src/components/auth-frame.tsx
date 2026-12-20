import { CompanyLogo } from "@/components/company-logo";
import { LangToggle } from "@/components/lang";
import { PhotoSlideshow } from "@/components/photo-slideshow";
import { getT } from "@/lib/i18n-server";

/** The sign-in pages: real solar photos fill the screen behind the logo and the form. */
export async function AuthFrame({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) {
  const { t } = await getT();
  return (
    <main className="auth-frame relative flex min-h-screen flex-col overflow-hidden text-white">
      <PhotoSlideshow />
      <div className="relative z-10 flex justify-end p-5">
        <LangToggle dark />
      </div>
      <div className="relative flex flex-1 flex-col items-center justify-center px-5 pt-2 pb-24">
        <div className="stagger w-full max-w-sm">
          <CompanyLogo size={124} className="mx-auto shadow-2xl shadow-black/50 ring-4 ring-white/25" />
          <p className="mt-5 text-center font-display text-2xl font-bold tracking-tight">Exclusive Solutions Ltd.</p>
          <p className="mt-1 text-center text-sm text-white/85">
            Powering <span className="font-semibold text-green-300">Green</span>. Building <span className="font-semibold text-amber-300">Tomorrow</span>.
          </p>
          <h1 className="mt-9 text-lg font-bold text-white">{t(title)}</h1>
          <div>
            <p className="mt-1 text-sm text-white/85">{t(intro)}</p>
            {children}
          </div>
        </div>
      </div>
    </main>
  );
}
