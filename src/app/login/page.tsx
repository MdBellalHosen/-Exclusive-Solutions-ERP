import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthFrame } from "@/components/auth-frame";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <AuthFrame title="Sign in to the ERP" intro="Use the email and password your Admin gave you.">
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthFrame>
  );
}
