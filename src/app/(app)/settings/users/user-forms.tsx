"use client";

import { useActionState } from "react";
import { ROLE_LABELS, ROLES } from "@/lib/permissions";
import { addUserAction, userAction, type UserActionState } from "./actions";

const input =
  "mt-1 block w-full rounded-md border border-slate-300 px-2 py-1.5 text-sm focus:border-brand-600 focus:outline-none focus:ring-1 focus:ring-brand-600";

function Feedback({ state }: { state: UserActionState }) {
  if (!state) return null;
  return (
    <>
      {state.error && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {state.error}
        </p>
      )}
      {state.message && (
        <p role="status" className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
          {state.message}
        </p>
      )}
      {state.temporaryPassword && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <p>
            Temporary password for {state.forName}:{" "}
            <code className="select-all rounded bg-white px-1.5 py-0.5 font-mono">{state.temporaryPassword}</code>
          </p>
          <p className="mt-1 text-xs">
            It is shown only once. Give it to them in person or by phone, and ask them to change it under
            Security after signing in.
          </p>
        </div>
      )}
    </>
  );
}

export function AddUserForm() {
  const [state, formAction, pending] = useActionState(addUserAction, undefined);
  return (
    <form action={formAction} className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
      <h2 className="text-base font-semibold">Add a person</h2>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className="text-sm font-medium text-slate-700">
          Name
          <input name="name" required className={input} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Email
          <input name="email" type="email" required className={input} />
        </label>
        <label className="text-sm font-medium text-slate-700">
          Role
          <select name="role" required defaultValue="ACCOUNTS_ASSISTANT" className={input}>
            {ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Feedback state={state} />
      <button
        type="submit"
        disabled={pending}
        className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-60"
      >
        {pending ? "Adding…" : "Add person"}
      </button>
    </form>
  );
}

export function UserControls({
  userId,
  name,
  roles,
  active,
  isSelf,
}: {
  userId: string;
  name: string;
  roles: string[];
  active: boolean;
  isSelf: boolean;
}) {
  const [state, formAction, pending] = useActionState(userAction, undefined);

  return (
    <div className="space-y-3">
      <form action={formAction} className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <input type="hidden" name="intent" value="roles" />
        <input type="hidden" name="userId" value={userId} />
        {ROLES.map((role) => (
          <label key={role} className="flex items-center gap-1.5 text-sm text-slate-700">
            <input type="checkbox" name="roles" value={role} defaultChecked={roles.includes(role)} />
            {ROLE_LABELS[role]}
          </label>
        ))}
        <button type="submit" disabled={pending} className="text-sm font-medium text-brand-700">
          Save roles
        </button>
      </form>

      <form action={formAction} className="flex flex-wrap gap-4">
        <input type="hidden" name="userId" value={userId} />
        <input type="hidden" name="name" value={name} />
        <button
          type="submit"
          name="intent"
          value="reset-password"
          disabled={pending}
          onClick={(e) => {
            if (!window.confirm(`Reset ${name}'s password? They will be signed out everywhere.`)) e.preventDefault();
          }}
          className="text-sm text-slate-600 underline"
        >
          Reset password
        </button>
        {!isSelf && (
          <button
            type="submit"
            name="intent"
            value={active ? "deactivate" : "reactivate"}
            disabled={pending}
            onClick={(e) => {
              if (active && !window.confirm(`Deactivate ${name}? They will be signed out and cannot sign in.`)) {
                e.preventDefault();
              }
            }}
            className={`text-sm underline ${active ? "text-red-700" : "text-slate-600"}`}
          >
            {active ? "Deactivate" : "Reactivate"}
          </button>
        )}
      </form>

      <Feedback state={state} />
    </div>
  );
}
