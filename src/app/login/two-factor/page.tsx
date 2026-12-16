import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthFrame } from "@/components/auth-frame";
import { TwoFactorForm } from "./two-factor-form";

export const metadata: Metadata = { title: "Verification code" };

export default function TwoFactorPage() {
  return (
    <AuthFrame title="Enter your verification code" intro="Open your authenticator app and enter the 6-digit code for Exclusive Solutions ERP.">
      <Suspense>
        <TwoFactorForm />
      </Suspense>
    </AuthFrame>
  );
}
