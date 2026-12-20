"use client";

import { useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, EyeOff } from "lucide-react";
import { useT } from "@/components/lang";
import { authClient } from "@/lib/auth-client";
import { safeNextPath } from "@/lib/safe-redirect";

export function LoginForm() {
  const { t } = useT();
  const router = useRouter();
  const [visible, setVisible] = useState(false);
  const next = safeNextPath(useSearchParams().get("next"));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    const form = new FormData(event.currentTarget);
    const { data, error } = await authClient.signIn.email({
      email: String(form.get("email") ?? ""),
      password: String(form.get("password") ?? ""),
    });

    if (error) {
      setPending(false);
      setError(error.message ?? t("Sign-in failed. Check your email and password."));
      return;
    }

    // Users with 2FA get a second step before any session exists.
    if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
      router.push(`/login/two-factor?next=${encodeURIComponent(next)}`);
      return;
    }

    router.push(next);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="mt-6 space-y-4">
      <div>
        <label htmlFor="email" className="block text-sm font-medium text-white">
          {t("Email")}
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          className="mt-1.5 block w-full rounded-2xl border border-white/45 bg-black/45 px-4 py-3 text-base text-white backdrop-blur-sm"
        />
      </div>
      <div>
        <label htmlFor="password" className="block text-sm font-medium text-white">
          {t("Password")}
        </label>
        <div className="relative mt-1.5">
          <input
            id="password"
            name="password"
            type={visible ? "text" : "password"}
            autoComplete="current-password"
            required
            className="block w-full rounded-2xl border border-white/45 bg-black/45 px-4 py-3 text-base text-white backdrop-blur-sm pr-12"
          />
          <button
            type="button"
            onClick={() => setVisible(!visible)}
            aria-label={visible ? t("Hide password") : t("Show password")}
            className="absolute inset-y-0 right-1 grid w-11 place-items-center text-white/80 hover:text-white"
          >
            {visible ? <EyeOff aria-hidden="true" className="size-4.5" /> : <Eye aria-hidden="true" className="size-4.5" />}
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-full bg-green-700 px-4 py-3 text-base font-semibold text-white shadow-lg shadow-black/30 transition hover:bg-green-800 active:scale-[0.99] disabled:opacity-60"
      >
        {pending ? t("Signing in…") : t("Sign in")}
      </button>
      <p className="text-center text-sm text-white/85">{t("Forgot your password? Ask an Admin to reset it.")}</p>
    </form>
  );
}
