import type { Metadata } from "next";
import { Suspense } from "react";
import { CompanyLogo } from "@/components/company-logo";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <CompanyLogo size={96} className="mx-auto shadow-sm ring-1 ring-slate-200" />
        <p className="mt-4 text-center text-sm font-semibold text-brand-700">Exclusive Solutions Ltd.</p>
        <h1 className="mt-1 text-center text-xl font-semibold">Sign in to the ERP</h1>
        <p className="mt-1 text-center text-sm text-slate-600">Use the email and password your Admin gave you.</p>
        <Suspense>
          <LoginForm />
        </Suspense>
      </div>
    </main>
  );
}
