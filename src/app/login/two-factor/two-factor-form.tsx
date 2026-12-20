"use client";

import { useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useT } from "@/components/lang";
import { authClient } from "@/lib/auth-client";
import { safeNextPath } from "@/lib/safe-redirect";

export function TwoFactorForm() {
  const { t } = useT();
  const router = useRouter();
  const next = safeNextPath(useSearchParams().get("next"));
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    const code = String(new FormData(event.currentTarget).get("code") ?? "").trim();
    const { error } = useBackupCode
      ? await authClient.twoFactor.verifyBackupCode({ code })
      : await authClient.twoFactor.verifyTotp({ code });

    if (error) {
      setPending(false);
      setError(error.message ?? t("That code did not work. Try again."));
      return;
    }

    router.push(next);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="mt-6 space-y-4">
      <div>
        <label htmlFor="code" className="block text-sm font-medium text-white">
          {useBackupCode ? t("Backup code") : t("6-digit code")}
        </label>
        <input
          id="code"
          name="code"
          required
          autoComplete="one-time-code"
          inputMode={useBackupCode ? "text" : "numeric"}
          pattern={useBackupCode ? undefined : "[0-9]{6}"}
          className="mt-1.5 block w-full rounded-2xl border border-white/45 bg-black/45 px-4 py-3 text-center text-xl tracking-widest text-white backdrop-blur-sm"
        />
      </div>

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="w-full rounded-full bg-green-700 px-4 py-3 text-base font-semibold text-white shadow-lg shadow-black/30 transition hover:bg-green-800 disabled:opacity-60"
      >
        {pending ? t("Checking…") : t("Verify")}
      </button>

      <button
        type="button"
        onClick={() => {
          setUseBackupCode(!useBackupCode);
          setError(null);
        }}
        className="w-full text-sm text-white/90 underline"
      >
        {useBackupCode ? t("Use the authenticator app instead") : t("Lost your phone? Use a backup code")}
      </button>
    </form>
  );
}
