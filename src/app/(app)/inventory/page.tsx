import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Boxes, CircleAlert, Coins, TriangleAlert } from "lucide-react";
import { DonutChart } from "@/components/charts";
import { EmptyNote, FigureCard, PageHeader, SectionCard, StockLevelBadge } from "@/components/figures";
import { LiveBadge } from "@/components/live";
import { topParts, wholeTaka } from "@/lib/chart";
import { DEFAULT_COMPANY_ID } from "@/lib/company";
import { formatDate } from "@/lib/dates";
import { prisma } from "@/lib/db";
import { toBusinessDate } from "@/lib/fiscal-year";
import { getT } from "@/lib/i18n-server";
import { formatTaka, sumAmounts } from "@/lib/money";
import { can, canViewVouchers } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { MOVEMENT_LABELS, STOCK_CATEGORIES, STOCK_CATEGORY_LABELS } from "@/lib/stock";
import { recentMovements, stockList } from "@/modules/inventory/stock";
import { AddItemForm, DeleteButton, ItemActions, MovementForm } from "./stock-forms";

export const metadata: Metadata = { title: "Inventory" };

export default async function InventoryPage() {
  const user = await requireUser();
  if (!canViewVouchers(user.roles)) redirect("/?denied=1");
  const { t } = await getT();
  const canEdit = can(user.roles, "documents.draft");
  const admin = user.roles.includes("ADMIN");
  const [items, movements, projects] = await Promise.all([
    stockList(prisma, DEFAULT_COMPANY_ID),
    recentMovements(prisma, DEFAULT_COMPANY_ID),
    canEdit
      ? prisma.project.findMany({
          where: { companyId: DEFAULT_COMPANY_ID, status: { in: ["PLANNED", "RUNNING", "COMMISSIONED"] } },
          orderBy: { code: "asc" },
          select: { id: true, code: true, name: true },
        })
      : [],
  ]);
  const byValue = [...items].filter((i) => Number(i.value) > 0).sort((a, b) => Number(b.value) - Number(a.value));
  const count = (level: string) => String(items.filter((i) => i.level === level).length);

  return (
    <div className="space-y-6">
      <PageHeader title={t("Inventory")} intro={t("Panels, inverters, batteries and the rest: what is in the store and where it went.")}>
        <LiveBadge />
      </PageHeader>

      <section className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="relative overflow-hidden rounded-2xl bg-brand-900 p-5 text-white shadow-card">
          <Image src="/photos/panel.webp" alt="" fill unoptimized sizes="25vw" className="object-cover" />
          <div aria-hidden="true" className="absolute inset-0 bg-brand-900/75" />
          <div className="relative">
            <span className="grid size-10 place-items-center rounded-full bg-white/15 text-amber-300">
              <Coins aria-hidden="true" className="size-5" />
            </span>
            <p className="mt-3 text-sm text-white/90">{t("Stock value")}</p>
            <p className="mt-0.5 text-2xl font-bold tabular-nums">{wholeTaka(sumAmounts(items.map((i) => i.value)))}</p>
            <p className="mt-1 text-sm text-white/85">{t("At the latest purchase price")}</p>
          </div>
        </div>
        <FigureCard icon={Boxes} tone="bg-brand-50 text-brand-500" label={t("Items")} text={String(items.length)} note={t("Kept in the store")} />
        <FigureCard icon={TriangleAlert} tone="bg-amber-50 text-amber-600" label={t("Running low")} text={count("low")} note={t("At or under the reorder level")} />
        <FigureCard icon={CircleAlert} tone="bg-red-50 text-red-700" label={t("Out of stock")} text={count("out")} note={t("Nothing left to issue")} />
      </section>

      {canEdit && <AddItemForm open={items.length === 0} />}

      {items.length === 0 ? (
        <EmptyNote>{t("No items yet. Add the first one to start counting stock.")}</EmptyNote>
      ) : (
        <>
          <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white shadow-card">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="text-left text-xs">
                <tr>
                  <th className="px-5 py-3">{t("Item")}</th>
                  <th className="px-4 py-3">{t("Category")}</th>
                  <th className="px-4 py-3 text-right">{t("On hand")}</th>
                  <th className="px-4 py-3">{t("Status")}</th>
                  <th className="px-4 py-3 text-right">{t("Price")}</th>
                  <th className="px-4 py-3 text-right">{t("Value")}</th>
                  {canEdit && <th className="px-4 py-3" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => (
                  <tr key={item.id}>
                    <td className="px-5 py-3">
                      <span className="font-medium text-slate-900">{item.name}</span>
                      <span className="block text-xs text-slate-600">{item.sku}</span>
                    </td>
                    <td className="px-4 py-3">{t(STOCK_CATEGORY_LABELS[item.category])}</td>
                    <td className="px-4 py-3 text-right font-semibold whitespace-nowrap tabular-nums">
                      {item.onHand} <span className="font-normal text-slate-600">{item.unit}</span>
                    </td>
                    <td className="px-4 py-3">
                      <StockLevelBadge level={item.level} t={t} />
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatTaka(item.unitCost)}</td>
                    <td className="px-4 py-3 text-right font-medium tabular-nums">{wholeTaka(item.value)}</td>
                    {canEdit && (
                      <td className="px-4 py-3">
                        <ItemActions item={item} admin={admin} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="stagger grid gap-4 lg:grid-cols-3">
            {canEdit && (
              <MovementForm
                items={items.map(({ id, sku, name, unit, onHand }) => ({ id, sku, name, unit, onHand }))}
                projects={projects.map((p) => ({ id: p.id, label: `${p.code} ${p.name}` }))}
                today={toBusinessDate()}
              />
            )}
            <DonutChart
              title={t("Value by category")}
              note={t("At the latest purchase price")}
              parts={topParts(
                STOCK_CATEGORIES.map((c) => ({ name: t(STOCK_CATEGORY_LABELS[c]), value: items.filter((i) => i.category === c).reduce((sum, i) => sum + Number(i.value), 0) })),
                t("Other"),
              )}
            />
            <SectionCard title={t("Most valuable stock")}>
              <p className="-mt-2 mb-4 text-sm text-slate-600">{t("Value on hand, item by item")}</p>
              <ul className="space-y-3.5 text-sm">
                {byValue.slice(0, 8).map((item) => (
                  <li key={item.id}>
                    <p className="flex justify-between gap-3">
                      <span className="min-w-0 truncate">{item.name}</span>
                      <span className="shrink-0 font-semibold tabular-nums">{wholeTaka(item.value)}</span>
                    </p>
                    <div aria-hidden="true" className="mt-1.5 h-2 rounded-full bg-slate-100">
                      <div className="anim-grow-across h-full rounded-full bg-(--chart-revenue)" style={{ width: `${Math.max(1, (Number(item.value) / Number(byValue[0].value)) * 100)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </SectionCard>
          </div>

          <SectionCard title={t("Recent movements")}>
            {movements.length === 0 ? (
              <EmptyNote>{t("No stock has moved yet.")}</EmptyNote>
            ) : (
              <ul className="divide-y divide-slate-100 text-sm">
                {movements.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">
                    <span className="min-w-0">
                      <span className="font-medium text-slate-900">{t(MOVEMENT_LABELS[m.type])}</span>: {m.item}
                      <span className="block text-xs text-slate-600">
                        {formatDate(m.date)} · {m.by}
                        {m.project && (
                          <>
                            {" · "}
                            <Link href={`/projects/${m.project.id}`} className="underline">
                              {m.project.code} {m.project.name}
                            </Link>
                          </>
                        )}
                        {m.note && ` · ${m.note}`}
                      </span>
                    </span>
                    <span className="ml-auto flex items-center gap-3">
                      <span className={`font-semibold tabular-nums ${m.quantity.startsWith("-") ? "text-red-700" : "text-green-700"}`}>
                        {m.quantity.startsWith("-") ? m.quantity : `+${m.quantity}`} {m.unit}
                      </span>
                      {admin && <DeleteButton kind="movement" id={m.id} question={t("Delete this movement of {name}? This cannot be undone.", { name: m.item })} />}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </>
      )}
      <p className="text-sm text-slate-600">{t("Stock is counted in units here. The cost reaches the books from the supplier's bill, so nothing is counted twice.")}</p>
    </div>
  );
}
