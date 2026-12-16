"use client";

import { useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { authClient } from "@/lib/auth-client";
import { safeNextPath } from "@/lib/safe-redirect";

export function TwoFactorForm() {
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
      setError(error.message ?? "That code did not work. Try again.");
      return;
    }

    router.push(next);
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="mt-6 space-y-4">
      <div>
        <label htmlFor="code" className="block text-sm font-medium text-slate-700">
          {useBackupCode ? "Backup code" : "6-digit code"}
        </label>
        <input
          id="code"
          name="code"
          required
          autoComplete="one-time-code"
          inputMode={useBackupCode ? "text" : "numeric"}
          pattern={useBackupCode ? undefined : "[0-9]{6}"}
          className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-center text-lg tracking-widest"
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
        className="w-full rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
      >
        {pending ? "Checking…" : "Verify"}
      </button>

      <button
        type="button"
        onClick={() => {
          setUseBackupCode(!useBackupCode);
          setError(null);
        }}
        className="w-full text-sm text-slate-600 underline"
      >
        {useBackupCode ? "Use the authenticator app instead" : "Lost your phone? Use a backup code"}
      </button>
    </form>
  );
}
