import Link from "next/link";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, FileText, NotebookPen, type LucideIcon } from "lucide-react";
import { EmptyNote } from "@/components/figures";
import { formatDate } from "@/lib/dates";
import { BUSINESS_TIME_ZONE } from "@/lib/fiscal-year";
import type { Lang, Translate } from "@/lib/i18n";
import { VOUCHER_TYPE_LABELS } from "@/lib/labels";
import { formatTaka } from "@/lib/money";
import type { recentActivity } from "@/modules/reports/analytics";

const ICONS: Record<string, [LucideIcon, string]> = {
  RECEIPT: [ArrowDownLeft, "bg-green-50 text-green-700"],
  PAYMENT: [ArrowUpRight, "bg-amber-50 text-amber-700"],
  CONTRA: [ArrowLeftRight, "bg-brand-50 text-brand-500"],
  JOURNAL: [NotebookPen, "bg-slate-100 text-slate-600"],
};

/** The latest entries: what it was, who with, when it was posted and by whom. */
export function ActivityList({ items, t, lang }: { items: Awaited<ReturnType<typeof recentActivity>>; t: Translate; lang: Lang }) {
  if (items.length === 0) return <EmptyNote>{t("Nothing posted yet.")}</EmptyNote>;
  const when = new Intl.DateTimeFormat(lang === "bn" ? "bn-BD-u-nu-latn" : "en-GB", {
    timeZone: BUSINESS_TIME_ZONE,
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return (
    <ul className="divide-y divide-slate-100 text-sm">
      {items.map((v) => {
        const [Icon, look] = ICONS[v.type] ?? [FileText, "bg-brand-50 text-brand-500"];
        return (
          <li key={v.id} className="flex items-center gap-3 py-2.5">
            <span className={`grid size-9 shrink-0 place-items-center rounded-full ${look}`}>
              <Icon aria-hidden="true" className="size-4" />
            </span>
            <span className="min-w-0 flex-1">
              <Link href={`/vouchers/${v.id}`} className="block truncate font-medium text-slate-900 hover:underline">
                {t(VOUCHER_TYPE_LABELS[v.type] ?? v.type)}
                {v.text && `: ${v.text}`}
              </Link>
              <span className="block truncate text-xs text-slate-600">
                {[v.number, v.postedAt ? when.format(new Date(v.postedAt)) : formatDate(v.date), v.by].filter(Boolean).join(" · ")}
              </span>
            </span>
            <span className="shrink-0 font-semibold tabular-nums">{formatTaka(v.amount, { decimals: 0 })}</span>
          </li>
        );
      })}
    </ul>
  );
}
