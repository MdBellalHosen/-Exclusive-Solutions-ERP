import Image from "next/image";
import Link from "next/link";
import { CircleAlert, CircleCheck, MapPin, TrendingDown, TrendingUp, TriangleAlert, type LucideIcon } from "lucide-react";
import { Sparkline } from "@/components/charts";
import { CountUp } from "@/components/live";
import { shortTaka } from "@/lib/chart";
import type { Translate } from "@/lib/i18n";
import { PROJECT_STATUS_LABELS, PROJECT_TYPE_LABELS } from "@/lib/labels";

export const card = "rounded-2xl border border-slate-200/80 bg-white p-5";
export const primaryButton = "inline-flex items-center gap-2 rounded-full bg-brand-600 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-brand-700";
export const pill = (active: boolean) =>
  `rounded-full border px-4 py-2 text-sm font-medium transition ${active ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-brand-300"}`;

export function PageHeader({ title, intro, children }: { title: string; intro: string; children?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-bold sm:text-3xl">{title}</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">{intro}</p>
      </div>
      {children && <div className="flex flex-wrap items-center gap-3">{children}</div>}
    </header>
  );
}

/** One headline figure, with its change and the line of how it got there. */
export function FigureCard({
  icon: Icon,
  tone,
  label,
  value,
  text,
  note,
  percent,
  goodWhenUp = true,
  spark,
  href,
}: {
  icon: LucideIcon;
  tone: string;
  label: string;
  /** An amount in Taka; or give `text` for anything else. */
  value?: string;
  text?: string;
  note?: string;
  /** Change as a percentage, e.g. "12.4" or "-3.0", already written out in `note`. */
  percent?: string | null;
  goodWhenUp?: boolean;
  spark?: { values: number[]; color: string };
  href?: string;
}) {
  const up = percent ? !percent.startsWith("-") : null;
  const Arrow = up ? TrendingUp : TrendingDown;
  const body = (
    <>
      <span className={`grid size-10 place-items-center rounded-full ${tone}`}>
        <Icon aria-hidden="true" className="size-5" />
      </span>
      <p className="mt-3 text-sm text-slate-600">{label}</p>
      <p className={`mt-0.5 text-2xl font-bold tabular-nums ${value?.startsWith("-") ? "text-red-700" : "text-brand-800"}`}>
        {value === undefined ? text : <CountUp value={value} />}
      </p>
      {note && (
        <p className={`mt-1 flex items-center gap-1.5 text-sm ${up === null ? "text-slate-600" : up === goodWhenUp ? "text-green-700" : "text-red-700"}`}>
          {up !== null && <Arrow aria-hidden="true" className="size-4 shrink-0" />}
          {note}
        </p>
      )}
      {spark && <Sparkline {...spark} />}
    </>
  );
  return href ? (
    <Link href={href} className={`${card} block min-w-0 transition hover:-translate-y-1 hover:border-brand-200 hover:shadow-lift`}>
      {body}
    </Link>
  ) : (
    <div className={`${card} min-w-0`}>{body}</div>
  );
}

export function SectionCard({ title, href, link, className = "", children }: { title: string; href?: string; link?: string; className?: string; children: React.ReactNode }) {
  return (
    <section className={`${card} min-w-0 ${className}`}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold">{title}</h2>
        {href && (
          <Link href={href} className="shrink-0 text-sm font-medium text-brand-500 hover:underline">
            {link}
          </Link>
        )}
      </div>
      {children}
    </section>
  );
}

export function EmptyNote({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-600">{children}</p>;
}

export function ProgressBar({ percent, label }: { percent: number; label: string }) {
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className="h-2.5 overflow-hidden rounded-full bg-slate-200/80">
      <div className="anim-grow-across relative h-full overflow-hidden rounded-full bg-green-600 transition-[width] duration-700" style={{ width: `${percent}%` }}>
        {percent > 0 && percent < 100 && <span aria-hidden="true" className="anim-shine absolute inset-0 bg-gradient-to-r from-transparent via-white/45 to-transparent" />}
      </div>
    </div>
  );
}

/** A photo of the kind of project it is, not of the site itself. */
const TYPE_PHOTOS: Record<string, string> = {
  ROOFTOP: "rooftop",
  ON_GRID: "install",
  HYBRID: "home",
  OFF_GRID: "panel",
  BIPV: "rooftop",
  BESS: "field",
  UTILITY_SCALE: "sunrise",
  EV_CHARGING: "ev",
  CONSTRUCTION: "install",
  OTHER: "field",
};

export function ProjectPhoto({ type, className = "" }: { type: string; className?: string }) {
  return <Image src={`/photos/${TYPE_PHOTOS[type] ?? "field"}.webp`} alt="" fill unoptimized sizes="(min-width: 1024px) 33vw, 100vw" className={`object-cover ${className}`} />;
}

const STATUS_DOTS: Record<string, string> = { RUNNING: "bg-green-500", PLANNED: "bg-amber-400", COMMISSIONED: "bg-brand-500", CLOSED: "bg-slate-500", CANCELLED: "bg-red-500" };

export type ProjectCardData = {
  id: string;
  code: string;
  name: string;
  type: string;
  status: string;
  progress: number;
  customer: string | null;
  district: string | null;
  capacityKw: number | null;
  capacityKwh: number | null;
  contractValue: string;
  revenue: string;
  marginPercent: string | null;
};

export function ProjectCard({ project: p, t }: { project: ProjectCardData; t: Translate }) {
  const capacity = [p.capacityKw ? `${p.capacityKw} kW` : "", p.capacityKwh ? `${p.capacityKwh} kWh` : ""].filter(Boolean).join(" + ");
  return (
    <Link href={`/projects/${p.id}`} className="group block min-w-0 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card transition hover:-translate-y-1 hover:shadow-lift">
      <div className="relative h-36 overflow-hidden bg-brand-900">
        <ProjectPhoto type={p.type} className="transition-transform duration-700 group-hover:scale-110" />
        <div className="absolute inset-0 bg-gradient-to-t from-brand-900/85 via-brand-900/15 to-transparent" />
        <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-brand-800">
          <span aria-hidden="true" className={`size-2 rounded-full ${STATUS_DOTS[p.status]}`} />
          {t(PROJECT_STATUS_LABELS[p.status])}
        </span>
        <p className="absolute right-3 bottom-2.5 left-3 flex justify-between gap-2 text-sm font-medium text-white">
          <span>{p.code}</span>
          <span>{capacity || t(PROJECT_TYPE_LABELS[p.type])}</span>
        </p>
      </div>
      <div className="p-4">
        <p className="truncate font-semibold text-brand-800">{p.name}</p>
        <p className="mt-0.5 flex items-center gap-1 text-sm text-slate-600">
          {p.district && <MapPin aria-hidden="true" className="size-3.5 shrink-0" />}
          <span className="truncate">{[p.district, p.customer].filter(Boolean).join(" · ") || t(PROJECT_TYPE_LABELS[p.type])}</span>
        </p>
        <p className="mt-3 mb-1.5 flex justify-between text-sm">
          <span className="text-slate-600">{t("Work done")}</span>
          <span className="font-semibold text-brand-800 tabular-nums">{p.progress}%</span>
        </p>
        <ProgressBar percent={p.progress} label={`${p.name}: ${t("Work done")}`} />
        <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-sm">
          {[
            [t("Contract"), shortTaka(Number(p.contractValue), t)],
            [t("Billed"), shortTaka(Number(p.revenue), t)],
            [t("Margin"), p.marginPercent === null ? "—" : `${p.marginPercent}%`],
          ].map(([name, value]) => (
            <div key={name} className="min-w-0">
              <dt className="text-xs text-slate-600">{name}</dt>
              <dd className={`truncate font-semibold tabular-nums ${value.startsWith("-") ? "text-red-700" : "text-slate-900"}`}>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Link>
  );
}

const LEVELS = {
  ok: [CircleCheck, "bg-green-50 text-green-800", "In stock"],
  low: [TriangleAlert, "bg-amber-50 text-amber-800", "Running low"],
  out: [CircleAlert, "bg-red-50 text-red-700", "Out of stock"],
} as const;

/** In stock, running low or out: an icon and a word, never the colour alone. */
export function StockLevelBadge({ level, t }: { level: keyof typeof LEVELS; t: Translate }) {
  const [Icon, look, text] = LEVELS[level];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${look}`}>
      <Icon aria-hidden="true" className="size-3.5" />
      {t(text)}
    </span>
  );
}
