"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import QRCode from "react-qr-code";
import { authClient } from "@/lib/auth-client";

type Enrollment = { totpURI: string; backupCodes: string[] };

const inputClass =
  "mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600";
const buttonClass =
  "rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60";

export function TwoFactorSetup({ enabled, required }: { enabled: boolean; required: boolean }) {
  const router = useRouter();
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const password = String(new FormData(event.currentTarget).get("password") ?? "");
    const { data, error } = await authClient.twoFactor.enable({ password });
    setPending(false);
    if (error || !data || !("totpURI" in data)) {
      setError(error?.message ?? "Could not start setup. Check your password.");
      return;
    }
    const backupCodes =
      "backupCodes" in data && Array.isArray(data.backupCodes) ? data.backupCodes.map(String) : [];
    setEnrollment({ totpURI: String(data.totpURI), backupCodes });
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const code = String(new FormData(event.currentTarget).get("code") ?? "").trim();
    const { error } = await authClient.twoFactor.verifyTotp({ code });
    setPending(false);
    if (error) {
      setError(error.message ?? "That code did not work. Try the newest code in the app.");
      return;
    }
    setEnrollment(null);
    router.refresh();
  }

  async function turnOff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);
    const password = String(new FormData(event.currentTarget).get("password") ?? "");
    const { error } = await authClient.twoFactor.disable({ password });
    setPending(false);
    if (error) {
      setError(error.message ?? "Could not turn off 2FA. Check your password.");
      return;
    }
    router.refresh();
  }

  const errorBox = error && (
    <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
      {error}
    </p>
  );

  if (enabled) {
    return (
      <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-6">
        <p className="text-sm font-medium text-green-700">Two-factor authentication is on.</p>
        {required ? (
          <p className="text-sm text-slate-600">Your role requires it, so it cannot be turned off.</p>
        ) : (
          <form onSubmit={turnOff} className="space-y-3">
            <label htmlFor="off-password" className="block text-sm font-medium text-slate-700">
              Password, to turn it off
              <input id="off-password" name="password" type="password" required className={inputClass} />
            </label>
            {errorBox}
            <button type="submit" disabled={pending} className={buttonClass}>
              Turn off 2FA
            </button>
          </form>
        )}
      </section>
    );
  }

  if (!enrollment) {
    return (
      <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-6">
        <form onSubmit={start} className="space-y-3">
          <label htmlFor="password" className="block text-sm font-medium text-slate-700">
            Confirm your password to begin
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className={inputClass}
            />
          </label>
          {errorBox}
          <button type="submit" disabled={pending} className={buttonClass}>
            {pending ? "Starting…" : "Set up 2FA"}
          </button>
        </form>
      </section>
    );
  }

  return (
    <section className="space-y-6 rounded-lg border border-slate-200 bg-white p-6">
      <div>
        <h2 className="text-base font-semibold">1. Scan this code with your authenticator app</h2>
        <div className="mt-3 inline-block rounded-md border border-slate-200 bg-white p-3">
          <QRCode value={enrollment.totpURI} size={176} />
        </div>
      </div>

      <div>
        <h2 className="text-base font-semibold">2. Save your backup codes</h2>
        <p className="mt-1 text-sm text-slate-600">
          Each code works once if you lose your phone. Keep them somewhere safe, not on this computer.
        </p>
        <ul className="mt-3 grid grid-cols-2 gap-2 font-mono text-sm sm:grid-cols-5">
          {enrollment.backupCodes.map((code) => (
            <li key={code} className="rounded bg-slate-100 px-2 py-1 text-center">
              {code}
            </li>
          ))}
        </ul>
      </div>

      <form onSubmit={confirm} className="space-y-3">
        <h2 className="text-base font-semibold">3. Enter the 6-digit code from the app</h2>
        <input
          name="code"
          required
          inputMode="numeric"
          pattern="[0-9]{6}"
          autoComplete="one-time-code"
          aria-label="6-digit code"
          className={`${inputClass} max-w-40 text-center text-lg tracking-widest`}
        />
        {errorBox}
        <button type="submit" disabled={pending} className={buttonClass}>
          {pending ? "Checking…" : "Turn on 2FA"}
        </button>
      </form>
    </section>
  );
}
