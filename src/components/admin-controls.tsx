"use client";

import { useActionState, useState } from "react";
import { PencilLine, Trash2 } from "lucide-react";
import { deleteRecordAction, purgeRecordAction, reopenPostedAction } from "@/app/(app)/admin-actions";
import type { PurgeKind } from "@/modules/admin/purge";

const field = "mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm";
const primary =
  "rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60";
const secondary =
  "rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60";

const HOW: Record<"voucher" | "invoice" | "bill", string> = {
  voucher: "A reversal journal cancels this voucher's effect, and a draft copy opens for you to change and post again.",
  invoice:
    "A credit note (Mushak 6.7) cancels what is left on this invoice, and a draft copy opens for you to change and post again. Anything the customer already paid becomes a credit they can use.",
  bill: "A debit note cancels what is left on this bill, and a draft copy opens for you to change and post again. Anything already paid becomes an advance with the supplier.",
};

/** Admin only: change a posted voucher, invoice or bill the safe way. */
export function AdminReopen({ kind, id, today }: { kind: "voucher" | "invoice" | "bill"; id: string; today: string }) {
  const [state, formAction, pending] = useActionState(reopenPostedAction, undefined);
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <div className="print:hidden">
        <button type="button" onClick={() => setOpen(true)} className={`${secondary} inline-flex items-center gap-2`}>
          <PencilLine aria-hidden="true" className="size-4 text-amber-500" />
          Edit (Admin)
        </button>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-3 rounded-xl border border-amber-200 bg-white p-5 print:hidden">
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <PencilLine aria-hidden="true" className="size-4 text-amber-500" />
        Edit this posted {kind}
      </h2>
      <p className="text-sm text-slate-600">{HOW[kind]} This one stays in the books with its correction, so the history is kept.</p>
      {state?.error && (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          {state.error}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-medium text-slate-700">
          Date of the correction
          <input type="date" name="date" required defaultValue={today} className={field} />
        </label>
        <label className="text-sm font-medium text-slate-700 sm:col-span-2">
          Reason
          <input name="reason" required maxLength={300} placeholder="e.g. Wrong amount entered" className={field} />
        </label>
      </div>
      <div className="flex gap-3">
        <button type="submit" disabled={pending} className={primary}>
          {pending ? "Working…" : "Correct and open a draft"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className={secondary}>
          Back
        </button>
      </div>
    </form>
  );
}

/** Admin only: delete a customer, supplier or account that was never used. */
export function AdminDelete({
  kind,
  id,
  name,
  compact = false,
}: {
  kind: "customer" | "supplier" | "employee" | "account";
  id: string;
  name: string;
  compact?: boolean;
}) {
  const [state, formAction, pending] = useActionState(deleteRecordAction, undefined);
  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        if (!window.confirm(`Delete ${name} permanently? This works only if it was never used.`)) event.preventDefault();
      }}
      className={compact ? "inline" : "space-y-2 print:hidden"}
    >
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        disabled={pending}
        className={
          compact
            ? "text-red-700 hover:underline disabled:opacity-60"
            : "inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-60"
        }
      >
        {!compact && <Trash2 aria-hidden="true" className="size-4" />}
        {pending ? "Deleting…" : "Delete"}
      </button>
      {state?.error &&
        (compact ? (
          <span role="alert" className="ml-2 text-xs text-red-700">
            {state.error}
          </span>
        ) : (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {state.error}
          </p>
        ))}
    </form>
  );
}

const ALSO_REMOVED: Partial<Record<PurgeKind, string>> = {
  voucher: "Its ledger lines go too. If it belongs to an invoice, bill, note or expense, that is deleted with it.",
  invoice: "Its credit notes and ledger lines go too. Payments received for it stay, as unmatched money from the customer.",
  bill: "Its debit notes and ledger lines go too. Payments made for it stay, as an advance to the supplier.",
  credit_note: "Its ledger lines go too, and the invoice is owed in full again.",
  debit_note: "Its ledger lines go too, and the bill goes back to its first amount.",
  expense_claim: "Its payment voucher and ledger lines go too.",
  project: "Milestones and budgets go too. Entries tagged with it keep their amounts but lose the project tag.",
};

/** Admin only: delete a record completely, as if it had never been entered. */
export function AdminPurge({
  kind,
  id,
  label,
  compact = false,
  stay = false,
}: {
  kind: PurgeKind;
  id: string;
  label: string;
  compact?: boolean;
  stay?: boolean;
}) {
  const [state, formAction, pending] = useActionState(purgeRecordAction, undefined);
  const also = ALSO_REMOVED[kind];
  return (
    <form
      action={formAction}
      onSubmit={(event) => {
        const message = `Delete ${label} completely?\n\n${also ? `${also}\n\n` : ""}This cannot be undone. Only the audit trail will show it existed.`;
        if (!window.confirm(message)) event.preventDefault();
      }}
      className={compact ? "inline" : "space-y-2 print:hidden"}
    >
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      {stay && <input type="hidden" name="stay" value="1" />}
      <button
        type="submit"
        disabled={pending}
        className={
          compact
            ? "text-red-700 hover:underline disabled:opacity-60"
            : "inline-flex items-center gap-2 rounded-lg border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-60"
        }
      >
        {!compact && <Trash2 aria-hidden="true" className="size-4" />}
        {pending ? "Deleting…" : compact ? "Delete" : "Delete (Admin)"}
      </button>
      {state?.error &&
        (compact ? (
          <span role="alert" className="ml-2 text-xs text-red-700">
            {state.error}
          </span>
        ) : (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {state.error}
          </p>
        ))}
    </form>
  );
}
