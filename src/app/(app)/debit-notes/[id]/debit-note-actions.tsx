"use client";

import Link from "next/link";
import { useActionState } from "react";
import { debitNoteStatusAction } from "../actions";

const secondary =
  "rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60";

export function DebitNoteActions({
  id,
  canEdit,
  canPost,
}: {
  id: string;
  canEdit: boolean;
  canPost: boolean;
}) {
  const [state, formAction, pending] = useActionState(debitNoteStatusAction, undefined);

  return (
    <section className="space-y-3 print:hidden">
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
      <form action={formAction} className="flex flex-wrap gap-3">
        <input type="hidden" name="id" value={id} />
        {canPost && (
          <button
            type="submit"
            name="intent"
            value="post"
            disabled={pending}
            onClick={(e) => {
              if (!window.confirm("Post this debit note? It changes what we owe the supplier and cannot be changed or reversed.")) {
                e.preventDefault();
              }
            }}
            className="rounded-lg bg-brand-600 shadow-sm shadow-brand-900/10 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
          >
            Post debit note
          </button>
        )}
        {canEdit && (
          <Link href={`/debit-notes/${id}/edit`} className={secondary}>
            Edit
          </Link>
        )}
        {canEdit && (
          <button
            type="submit"
            name="intent"
            value="cancel"
            disabled={pending}
            onClick={(e) => {
              if (!window.confirm("Cancel this draft debit note?")) e.preventDefault();
            }}
            className="rounded-md px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-60"
          >
            Cancel draft
          </button>
        )}
        <button type="button" onClick={() => window.print()} className={secondary}>
          Print
        </button>
      </form>
    </section>
  );
}
