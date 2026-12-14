import type { Metadata } from "next";
import { requiresTwoFactor } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { ChangePasswordForm } from "./change-password-form";
import { TwoFactorSetup } from "./two-factor-setup";

export const metadata: Metadata = { title: "Security" };

export default async function SecurityPage() {
  const user = await requireUser({ allowMissingTwoFactor: true });
  const required = requiresTwoFactor(user.roles);

  return (
    <div className="max-w-2xl space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Security</h1>
        <p className="mt-1 text-sm text-slate-600">
          Two-factor authentication asks for a code from an authenticator app (Google
          Authenticator, Microsoft Authenticator, 1Password) each time you sign in.
        </p>
      </header>

      {required && !user.twoFactorEnabled && (
        <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Your role needs two-factor authentication. Turn it on below to use the rest of the ERP.
        </p>
      )}

      <TwoFactorSetup enabled={user.twoFactorEnabled} required={required} />

      <ChangePasswordForm />
    </div>
  );
}
