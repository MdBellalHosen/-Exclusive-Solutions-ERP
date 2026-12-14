"use client";

import { useState, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";

const MIN_LENGTH = 10;
const inputClass =
  "mt-1 block w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600";

export function ChangePasswordForm() {
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const currentPassword = String(data.get("currentPassword") ?? "");
    const newPassword = String(data.get("newPassword") ?? "");
    const repeat = String(data.get("repeat") ?? "");

    setDone(false);
    if (newPassword.length < MIN_LENGTH) return setError(`Use at least ${MIN_LENGTH} characters.`);
    if (newPassword !== repeat) return setError("The two new passwords do not match.");

    setPending(true);
    setError(null);
    const { error } = await authClient.changePassword({
      currentPassword,
      newPassword,
      revokeOtherSessions: true,
    });
    setPending(false);
    if (error) return setError(error.message ?? "Could not change the password. Check the current one.");
    form.reset();
    setDone(true);
  }

  return (
    <section className="space-y-4 rounded-lg border border-slate-200 bg-white p-6">
      <h2 className="text-base font-semibold">Change your password</h2>
      <p className="text-sm text-slate-600">
        If an Admin gave you a temporary password, replace it here. Other devices will be signed out.
      </p>
      <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-3">
        <label className="text-sm font-medium text-slate-700">
          Current password
          <input name="currentPassword" type="password" autoComplete="current-password" required className={inputClass} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          New password
          <input name="newPassword" type="password" autoComplete="new-password" required className={inputClass} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          New password again
          <input name="repeat" type="password" autoComplete="new-password" required className={inputClass} />
        </label>
        <div className="space-y-3 sm:col-span-3">
          {error && (
            <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
          {done && (
            <p role="status" className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
              Password changed.
            </p>
          )}
          <button
            type="submit"
            disabled={pending}
            className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
          >
            {pending ? "Saving…" : "Change password"}
          </button>
        </div>
      </form>
    </section>
  );
}
