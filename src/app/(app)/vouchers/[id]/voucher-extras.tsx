"use client";

import { useActionState } from "react";
import { attachAction, repeatAction } from "../extra-actions";

const field = "mt-1 block w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm";

function Feedback({ state }: { state: { error?: string; message?: string } | undefined }) {
  if (state?.error) return <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>;
  if (state?.message) return <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{state.message}</p>;
  return null;
}

export function AttachForm({ voucherId }: { voucherId: string }) {
  const [state, action, pending] = useActionState(attachAction, undefined);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="voucherId" value={voucherId} />
      <label className="text-sm font-medium text-slate-700">
        Add a photo or PDF <span className="font-normal text-slate-500">(up to 3 MB)</span>
        <input name="file" type="file" required accept="image/*,application/pdf" className="mt-1 block text-sm" />
      </label>
      <button type="submit" disabled={pending} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-60">
        {pending ? "Uploading…" : "Attach"}
      </button>
      <Feedback state={state} />
    </form>
  );
}

export function RepeatForm({ voucherId, name, day, start }: { voucherId: string; name: string; day: number; start: string }) {
  const [state, action, pending] = useActionState(repeatAction, undefined);
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="voucherId" value={voucherId} />
      <div className="grid gap-3 sm:grid-cols-4">
        <label className="text-sm font-medium text-slate-700">
          Name
          <input name="name" required maxLength={80} defaultValue={name} className={field} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Day of the month
          <input name="dayOfMonth" type="number" min={1} max={31} required defaultValue={day} className={field} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Starting
          <input name="startDate" type="date" required defaultValue={start} className={field} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Until <span className="font-normal text-slate-500">(optional)</span>
          <input name="endDate" type="date" className={field} />
        </label>
      </div>
      <Feedback state={state} />
      <button type="submit" disabled={pending} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-60">
        Repeat every month
      </button>
    </form>
  );
}
