"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { voucherStatusAction } from "../actions";

type PostOption = { allowed: true; label: string } | { allowed: false; reason: string } | null;

const primary =
  "rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60";
const secondary =
  "rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60";

export function VoucherActions({
  id,
  status,
  canEdit,
  canSubmit,
  canCancel,
  post,
  canReverse,
  today,
}: {
  id: string;
  status: string;
  canEdit: boolean;
  canSubmit: boolean;
  canCancel: boolean;
  post: PostOption;
  canReverse: boolean;
  today: string;
}) {
  const [state, formAction, pending] = useActionState(voucherStatusAction, undefined);
  const [reversing, setReversing] = useState(false);

  function confirmFirst(message: string) {
    return (event: React.MouseEvent<HTMLButtonElement>) => {
      if (!window.confirm(message)) event.preventDefault();
    };
  }

  return (
    <section className="space-y-4 print:hidden">
      {state?.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          {state.error}
        </p>
      )}
      {state?.message && (
        <p role="status" className="rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800">
          {state.message}
        </p>
      )}

      <form action={formAction} className="flex flex-wrap items-center gap-3">
        <input type="hidden" name="id" value={id} />

        {post?.allowed && (
          <button
            type="submit"
            name="intent"
            value="post"
            disabled={pending}
            onClick={confirmFirst("Post this voucher? Posted vouchers cannot be edited, only reversed.")}
            className={primary}
          >
            {post.label}
          </button>
        )}
        {canSubmit && (
          <button type="submit" name="intent" value="submit" disabled={pending} className={secondary}>
            Submit for posting
          </button>
        )}
        {canEdit && (
          <Link href={`/vouchers/${id}/edit`} className={secondary}>
            Edit
          </Link>
        )}
        {canCancel && (
          <button
            type="submit"
            name="intent"
            value="cancel"
            disabled={pending}
            onClick={confirmFirst("Cancel this voucher? It will stay in the list as cancelled.")}
            className="rounded-md px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-60"
          >
            Cancel voucher
          </button>
        )}
        {canReverse && !reversing && (
          <button type="button" onClick={() => setReversing(true)} className={secondary}>
            Reverse
          </button>
        )}
        <button type="button" onClick={() => window.print()} className={secondary}>
          Print
        </button>
      </form>

      {post && !post.allowed && status !== "CANCELLED" && (
        <p className="text-sm text-slate-600">{post.reason}</p>
      )}

      {reversing && (
        <form action={formAction} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="intent" value="reverse" />
          <h2 className="text-base font-semibold">Reverse this voucher</h2>
          <p className="text-sm text-slate-600">
            A new journal voucher will swap every debit and credit. This voucher stays in the books, linked to it.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="text-sm font-medium text-slate-700">
              Reversal date
              <input
                type="date"
                name="date"
                required
                defaultValue={today}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
              />
            </label>
            <label className="text-sm font-medium text-slate-700 sm:col-span-2">
              Reason
              <input
                name="reason"
                required
                placeholder="e.g. Paid twice by mistake"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
              />
            </label>
          </div>
          <div className="flex gap-3">
            <button type="submit" disabled={pending} className={primary}>
              {pending ? "Reversing…" : "Post reversal"}
            </button>
            <button type="button" onClick={() => setReversing(false)} className={secondary}>
              Back
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
