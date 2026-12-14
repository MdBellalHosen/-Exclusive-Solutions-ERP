import type { Metadata } from "next";
import { Suspense } from "react";
import { TwoFactorForm } from "./two-factor-form";

export const metadata: Metadata = { title: "Verification code" };

export default function TwoFactorPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-xl font-semibold">Enter your verification code</h1>
        <p className="mt-1 text-sm text-slate-600">
          Open your authenticator app and enter the 6-digit code for Exclusive Solutions ERP.
        </p>
        <Suspense>
          <TwoFactorForm />
        </Suspense>
      </div>
    </main>
  );
}
