import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans, Montserrat, Noto_Sans_Bengali } from "next/font/google";
import { LangProvider } from "@/components/lang";
import { getT, isDark } from "@/lib/i18n-server";
import "./globals.css";

const plex = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-plex", display: "swap" });

// Page titles, close to the geometric capitals of the logo's wordmark.
const montserrat = Montserrat({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-montserrat", display: "swap" });

const bengali = Noto_Sans_Bengali({
  subsets: ["bengali"],
  variable: "--font-bengali",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Exclusive Solutions ERP",
    template: "%s · Exclusive Solutions ERP",
  },
  description: "Accounts and ERP for Exclusive Solutions Ltd.",
  // Private business app: keep it out of search engines.
  robots: { index: false, follow: false },
};

/** The browser bar on phones takes the logo's navy. */
export const viewport: Viewport = { themeColor: "#003275" };

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [{ lang }, dark] = await Promise.all([getT(), isDark()]);
  return (
    <html lang={lang} data-theme={dark ? "dark" : "light"} className={`${plex.variable} ${montserrat.variable} ${bengali.variable}`}>
      <body className="min-h-screen bg-white font-sans text-slate-900 antialiased">
        <LangProvider lang={lang}>{children}</LangProvider>
      </body>
    </html>
  );
}
