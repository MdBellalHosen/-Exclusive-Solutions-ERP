"use client";

import { useActionState, useEffect, useState } from "react";
import { AdminDelete } from "@/components/admin-controls";
import { renameAccountAction, setAccountActiveAction } from "./actions";

export function AccountRowActions({ id, name, active }: { id: string; name: string; active: boolean }) {
  const [renameState, renameAction, renaming] = useActionState(renameAccountAction, undefined);
  const [toggleState, toggleAction, toggling] = useActionState(setAccountActiveAction, undefined);
  const [editing, setEditing] = useState(false);
  const error = renameState?.error ?? toggleState?.error;

  // Close the rename box once the new name is saved.
  useEffect(() => {
    if (renameState?.message) setEditing(false);
  }, [renameState]);

  return (
    <div className="flex flex-col items-end gap-1">
      {editing ? (
        <form action={renameAction} className="flex gap-2">
          <input type="hidden" name="id" value={id} />
          <input
            name="name"
            defaultValue={name}
            aria-label="New name"
            className="w-56 rounded-lg border border-slate-300 px-2 py-1 text-sm"
          />
          <button type="submit" disabled={renaming} className="text-sm font-medium text-brand-700">
            Save
          </button>
          <button type="button" onClick={() => setEditing(false)} className="text-sm text-slate-500">
            Back
          </button>
        </form>
      ) : (
        <div className="flex gap-3">
          <button type="button" onClick={() => setEditing(true)} className="text-sm text-brand-700">
            Rename
          </button>
          <form action={toggleAction}>
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="active" value={active ? "false" : "true"} />
            <button type="submit" disabled={toggling} className="text-sm text-slate-600">
              {active ? "Deactivate" : "Reactivate"}
            </button>
          </form>
          <span className="text-sm">
            <AdminDelete kind="account" id={id} name={name} compact />
          </span>
        </div>
      )}
      {error && (
        <p role="alert" className="max-w-xs text-right text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
