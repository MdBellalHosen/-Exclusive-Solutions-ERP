"use client";

import { useActionState, useState } from "react";
import { PencilLine, Plus, Trash2 } from "lucide-react";
import { useT } from "@/components/lang";
import { MOVEMENT_LABELS, STOCK_CATEGORIES, STOCK_CATEGORY_LABELS } from "@/lib/stock";
import type { StockRow } from "@/modules/inventory/stock";
import { deleteStockAction, moveStockAction, saveItemAction, type StockActionState } from "./actions";

const card = "rounded-2xl border border-slate-200/80 bg-white p-5";
const field = "mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm";
const label = "text-sm font-medium text-slate-700";
const primary = "rounded-full bg-brand-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-brand-700 disabled:opacity-60";

function Result({ state }: { state: StockActionState }) {
  const { t } = useT();
  if (state?.error) return <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>;
  if (state?.saved) return <p role="status" className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{t("Saved.")}</p>;
  return null;
}

const TYPES = ["IN", "OUT", "COUNT"] as const;

/** Receive stock, issue it to a project, or correct it to what was counted. */
export function MovementForm({ items, projects, today }: { items: Pick<StockRow, "id" | "sku" | "name" | "unit" | "onHand">[]; projects: { id: string; label: string }[]; today: string }) {
  const { t } = useT();
  const [type, setType] = useState<(typeof TYPES)[number]>("IN");
  const [itemId, setItemId] = useState(items[0]?.id ?? "");
  const [state, action, pending] = useActionState(moveStockAction, undefined);
  const item = items.find((i) => i.id === itemId) ?? items[0];

  return (
    <form action={action} className={`${card} space-y-4`}>
      <h2 className="text-base font-semibold">{t("Stock in, out or count")}</h2>
      <div className="grid grid-cols-3 gap-1 rounded-full bg-brand-50 p-1">
        {TYPES.map((value) => (
          <label
            key={value}
            className={`cursor-pointer rounded-full px-2 py-2 text-center text-sm font-medium transition has-focus-visible:outline-2 has-focus-visible:outline-brand-500 ${type === value ? "bg-brand-600 text-white" : "text-brand-700"}`}
          >
            <input type="radio" name="type" value={value} checked={type === value} onChange={() => setType(value)} className="sr-only" />
            {t(MOVEMENT_LABELS[value])}
          </label>
        ))}
      </div>
      <label className={`${label} block`}>
        {t("Item")}
        <select name="itemId" value={item?.id} onChange={(e) => setItemId(e.target.value)} className={field}>
          {items.map((i) => (
            <option key={i.id} value={i.id}>
              {i.name} ({i.onHand} {i.unit})
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={label}>
          {t(type === "COUNT" ? "Counted on the shelf" : "Quantity")} ({item?.unit})
          <input name="quantity" required inputMode="decimal" className={field} />
        </label>
        <label className={label}>
          {t("Date")}
          <input name="date" type="date" required defaultValue={today} className={field} />
        </label>
      </div>
      {type === "IN" && (
        <label className={`${label} block`}>
          {t("Price per unit (৳)")}
          <input name="unitCost" inputMode="decimal" placeholder={t("Leave empty to keep the price")} className={field} />
        </label>
      )}
      {type === "OUT" && (
        <label className={`${label} block`}>
          {t("For which project")}
          <select name="projectId" className={field}>
            <option value="">{t("None, sold or other")}</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className={`${label} block`}>
        {t("Note")}
        <input name="note" maxLength={300} className={field} />
      </label>
      <Result state={state} />
      <button type="submit" disabled={pending} className={primary}>
        {pending ? t("Saving…") : t("Save movement")}
      </button>
    </form>
  );
}

function ItemFields({ item }: { item?: StockRow }) {
  const { t } = useT();
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
      {item && <input type="hidden" name="id" value={item.id} />}
      <label className={label}>
        {t("Code")}
        <input name="sku" required maxLength={30} defaultValue={item?.sku} placeholder="PV-585" className={`${field} uppercase`} />
      </label>
      <label className={`${label} lg:col-span-2`}>
        {t("Name")}
        <input name="name" required maxLength={160} defaultValue={item?.name} placeholder="585 W mono solar panel" className={field} />
      </label>
      <label className={label}>
        {t("Category")}
        <select name="category" defaultValue={item?.category ?? "PANEL"} className={field}>
          {STOCK_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(STOCK_CATEGORY_LABELS[c])}
            </option>
          ))}
        </select>
      </label>
      <label className={label}>
        {t("Unit")}
        <input name="unit" required maxLength={12} defaultValue={item?.unit ?? "pcs"} className={field} />
      </label>
      <label className={label}>
        {t("Reorder level")}
        <input name="reorderLevel" inputMode="decimal" defaultValue={item?.reorderLevel ?? ""} className={field} />
      </label>
      <label className={`${label} lg:col-span-2`}>
        {t("Price per unit (৳)")}
        <input name="unitCost" inputMode="decimal" defaultValue={item?.unitCost ?? ""} className={field} />
      </label>
    </div>
  );
}

export function AddItemForm({ open: startOpen }: { open: boolean }) {
  const { t } = useT();
  const [open, setOpen] = useState(startOpen);
  const [state, action, pending] = useActionState(saveItemAction, undefined);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${primary} inline-flex items-center gap-2`}>
        <Plus aria-hidden="true" className="size-4" />
        {t("Add an item")}
      </button>
    );
  }
  return (
    <form action={action} className={`${card} w-full space-y-4`}>
      <h2 className="text-base font-semibold">{t("Add an item")}</h2>
      <ItemFields />
      <Result state={state} />
      <button type="submit" disabled={pending} className={primary}>
        {pending ? t("Saving…") : t("Save item")}
      </button>
    </form>
  );
}

/** Edit, for people who keep the stock; delete, for Admins. The form opens in a dialog over the table. */
export function ItemActions({ item, admin }: { item: StockRow; admin: boolean }) {
  const { t } = useT();
  const [editing, setEditing] = useState(false);
  const [state, action, pending] = useActionState(async (prev: StockActionState, formData: FormData) => {
    const result = await saveItemAction(prev, formData);
    if (result?.saved) setEditing(false);
    return result;
  }, undefined);
  return (
    <span className="flex items-start justify-end gap-1">
      <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-brand-700 hover:bg-brand-50">
        <PencilLine aria-hidden="true" className="size-4" />
        {t("Edit")}
      </button>
      {admin && <DeleteButton kind="item" id={item.id} question={t("Delete {name} and its whole stock history? This cannot be undone.", { name: item.name })} />}
      {editing && (
        <dialog
          ref={(node) => {
            if (node && !node.open) node.showModal();
          }}
          onClose={() => setEditing(false)}
          aria-label={t("Change {name}", { name: item.name })}
          className="m-auto w-[calc(100%-2rem)] max-w-3xl rounded-2xl bg-white p-6 text-left text-slate-900 shadow-2xl backdrop:bg-brand-900/45"
        >
          <form action={action} className="space-y-4">
            <h2 className="text-lg font-semibold">{t("Change {name}", { name: item.name })}</h2>
            <ItemFields item={item} />
            {state?.error && <Result state={state} />}
            <div className="flex gap-3">
              <button type="submit" disabled={pending} className={primary}>
                {pending ? t("Saving…") : t("Save item")}
              </button>
              <button type="button" onClick={() => setEditing(false)} className="rounded-full border border-slate-300 px-5 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                {t("Cancel")}
              </button>
            </div>
          </form>
        </dialog>
      )}
    </span>
  );
}

export function DeleteButton({ kind, id, question }: { kind: "item" | "movement"; id: string; question: string }) {
  const { t } = useT();
  const [state, action, pending] = useActionState(deleteStockAction, undefined);
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (!window.confirm(question)) event.preventDefault();
      }}
    >
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
      <button type="submit" disabled={pending} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-60">
        <Trash2 aria-hidden="true" className="size-4" />
        {pending ? t("Deleting…") : t("Delete")}
      </button>
      {state?.error && (
        <p role="alert" className="max-w-56 text-left text-xs whitespace-normal text-red-700">
          {state.error}
        </p>
      )}
    </form>
  );
}
