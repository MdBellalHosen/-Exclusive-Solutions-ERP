"use client";

import { useCallback, useRef, useState } from "react";
import { ChartColumn, Table2 } from "lucide-react";
import { useT } from "@/components/lang";
import { axisTicks, shortTaka, wholeTaka, type Part } from "@/lib/chart";

export type Series = { name: string; color: string; values: number[] };

/** A chart in a card, with a switch between the picture and its numbers as a table. */
function ChartCard({ title, note, className = "", table, children }: { title: string; note?: string; className?: string; table: React.ReactNode; children: React.ReactNode }) {
  const { t } = useT();
  const [asTable, setAsTable] = useState(false);
  return (
    <section className={`flex min-w-0 flex-col rounded-2xl border border-slate-200/80 bg-white p-5 ${className}`}>
      <h2 className="text-base font-semibold">{title}</h2>
      {note && <p className="mt-0.5 text-sm text-slate-600">{note}</p>}
      <div className="mt-4 flex-1">{asTable ? <div className="max-h-80 overflow-auto">{table}</div> : children}</div>
      <button type="button" onClick={() => setAsTable(!asTable)} className="mt-4 flex items-center gap-2 self-start text-sm font-medium text-brand-500 hover:underline print:hidden">
        {asTable ? <ChartColumn aria-hidden="true" className="size-4" /> : <Table2 aria-hidden="true" className="size-4" />}
        {asTable ? t("Show as a chart") : t("Show as a table")}
      </button>
    </section>
  );
}

function Empty() {
  const { t } = useT();
  return <p className="rounded-xl bg-slate-50 px-4 py-10 text-center text-sm text-slate-600">{t("Nothing to show for this period yet.")}</p>;
}

const HEIGHT = 250;
const PAD = { top: 10, right: 10, bottom: 26, left: 74 };

/** Lines or grouped bars over time, or across names, sharing one axis: Taka, or percent from 0 to 100. */
export function SeriesChart({
  kind,
  title,
  note,
  labels,
  series,
  first,
  percent = false,
  className,
}: {
  kind: "line" | "bar";
  title: string;
  note?: string;
  labels: string[];
  series: Series[];
  /** Heading of the first table column; Date when left out. */
  first?: string;
  percent?: boolean;
  className?: string;
}) {
  const { t } = useT();
  const box = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);

  // Runs each time the plot appears, so it is measured again after the table view.
  const plot = useCallback((node: HTMLDivElement) => {
    box.current = node;
    const observer = new ResizeObserver(() => setWidth(Math.max(260, node.clientWidth)));
    observer.observe(node);
    return () => {
      observer.disconnect();
      box.current = null;
    };
  }, []);

  const all = series.flatMap((s) => s.values);
  const empty = all.every((v) => v === 0);
  const ticks = percent ? [0, 25, 50, 75, 100] : axisTicks(Math.min(...all, 0), Math.max(...all, 0));
  const full = (v: number) => (percent ? `${v}%` : wholeTaka(v));
  const [low, high] = [ticks[0], ticks[ticks.length - 1]];
  const plotWidth = width - PAD.left - PAD.right;
  // Percent bars carry their number on top, so they need room above 100%.
  const top = percent ? 24 : PAD.top;
  const plotHeight = HEIGHT - top - PAD.bottom;
  const band = plotWidth / labels.length;
  const x = (i: number) => (kind === "bar" ? PAD.left + band * (i + 0.5) : PAD.left + (labels.length === 1 ? plotWidth / 2 : (plotWidth * i) / (labels.length - 1)));
  const y = (v: number) => top + plotHeight * (1 - (v - low) / (high - low));
  const every = Math.ceil(labels.length / Math.max(1, Math.floor(plotWidth / (kind === "bar" ? 58 : 70))));
  const barWidth = Math.min(22, (band * 0.72) / series.length);
  // A figure can be refreshed to fewer points while the pointer rests on the chart.
  const at = hover === null ? null : Math.min(hover, labels.length - 1);

  function move(clientX: number) {
    const from = clientX - (box.current?.getBoundingClientRect().left ?? 0) - PAD.left;
    const i = kind === "bar" ? Math.floor(from / band) : Math.round((from / plotWidth) * (labels.length - 1));
    setHover(Math.min(labels.length - 1, Math.max(0, i || 0)));
  }

  function bar(v: number, i: number, j: number): string {
    const h = Math.max(1, Math.abs(y(v) - y(0)));
    const r = Math.min(4, h, barWidth / 2);
    const left = x(i) - (barWidth * series.length + 2 * (series.length - 1)) / 2 + j * (barWidth + 2);
    const away = v > 0 ? -1 : 1;
    return `M${left} ${y(0)}v${away * (h - r)}q0 ${away * r} ${r} ${away * r}h${barWidth - 2 * r}q${r} 0 ${r} ${-away * r}v${-away * (h - r)}z`;
  }

  const table = (
    <table className="w-full text-sm">
      <thead className="text-left text-xs">
        <tr>
          <th className="px-3 py-2">{first ?? t("Date")}</th>
          {series.map((s) => (
            <th key={s.name} className="px-3 py-2 text-right">
              {s.name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {labels.map((label, i) => (
          <tr key={i}>
            <td className="px-3 py-1.5">{label}</td>
            {series.map((s) => (
              <td key={s.name} className="px-3 py-1.5 text-right tabular-nums">
                {full(s.values[i])}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <ChartCard title={title} note={note} className={className} table={table}>
      {empty ? (
        <Empty />
      ) : (
        <>
          {series.length > 1 && (
            <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-700">
              {series.map((s) => (
                <li key={s.name} className="flex items-center gap-2">
                  <span aria-hidden="true" className="h-1 w-4 rounded-full" style={{ background: s.color }} />
                  {s.name}
                </li>
              ))}
            </ul>
          )}
          <div
            ref={plot}
            className="relative touch-pan-y rounded-lg"
            tabIndex={0}
            role="img"
            aria-label={`${title}: ${series.map((s) => s.name).join(", ")}`}
            onPointerMove={(e) => move(e.clientX)}
            onPointerDown={(e) => move(e.clientX)}
            onPointerLeave={() => setHover(null)}
            onBlur={() => setHover(null)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
              e.preventDefault();
              const step = e.key === "ArrowRight" ? 1 : -1;
              setHover((h) => (h === null ? (step > 0 ? 0 : labels.length - 1) : Math.min(labels.length - 1, Math.max(0, h + step))));
            }}
          >
            <svg aria-hidden="true" viewBox={`0 0 ${width} ${HEIGHT}`} className="block h-[250px] w-full">
              {ticks.map((tick) => (
                <g key={tick}>
                  <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} stroke={tick === 0 ? "var(--color-slate-400)" : "var(--color-slate-200)"} />
                  <text x={PAD.left - 10} y={y(tick) + 4} textAnchor="end" className="fill-slate-600 text-xs">
                    {percent ? full(tick) : shortTaka(tick, t)}
                  </text>
                </g>
              ))}
              {labels.map((label, i) =>
                (labels.length - 1 - i) % every === 0 ? (
                  <text
                    key={i}
                    x={x(i)}
                    y={HEIGHT - 6}
                    textAnchor={kind === "line" && i === labels.length - 1 && labels.length > 1 ? "end" : "middle"}
                    className="fill-slate-600 text-xs"
                  >
                    {label}
                  </text>
                ) : null,
              )}
              {at !== null &&
                (kind === "line" ? (
                  <line x1={x(at)} x2={x(at)} y1={PAD.top} y2={HEIGHT - PAD.bottom} stroke="var(--color-slate-400)" />
                ) : (
                  <rect x={PAD.left + band * at} y={top} width={band} height={plotHeight} fill="var(--color-brand-500)" fillOpacity={0.07} rx={6} />
                ))}
              {kind === "line"
                ? series.map((s) => (
                    <g key={s.name}>
                      {series.length === 1 && (
                        <path
                          className="anim-fade"
                          fill={s.color}
                          fillOpacity={0.1}
                          d={`M${x(0)} ${y(0)}${s.values.map((v, i) => `L${x(i)} ${y(v)}`).join("")}L${x(labels.length - 1)} ${y(0)}Z`}
                        />
                      )}
                      <path
                        key={labels.join()}
                        className="anim-draw"
                        pathLength={1}
                        fill="none"
                        stroke={s.color}
                        strokeWidth={2}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        d={s.values.map((v, i) => `${i ? "L" : "M"}${x(i)} ${y(v)}`).join("")}
                      />
                      {(at !== null || labels.length === 1) && <circle cx={x(at ?? 0)} cy={y(s.values[at ?? 0])} r={5} fill={s.color} stroke="var(--background-color-white)" strokeWidth={2} />}
                    </g>
                  ))
                : labels.map((label, i) =>
                    series.map((s, j) =>
                      s.values[i] === 0 ? null : (
                        <path
                          key={`${label}-${s.name}`}
                          className={s.values[i] > 0 ? "anim-grow-up" : "anim-grow-down"}
                          style={{ animationDelay: `${Math.min(i * 40, 480)}ms` }}
                          fill={s.color}
                          d={bar(s.values[i], i, j)}
                        />
                      ),
                    ),
                  )}
              {percent &&
                band >= 30 &&
                series[0].values.map((v, i) => (
                  <text key={i} x={x(i)} y={y(v) - 7} textAnchor="middle" className="fill-slate-700 text-xs font-semibold">
                    {full(v)}
                  </text>
                ))}
            </svg>
            {at !== null && (
              <div
                className="pointer-events-none absolute top-1 z-10 min-w-44 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm shadow-lift"
                style={x(at) > width / 2 ? { right: width - x(at) + 14 } : { left: x(at) + 14 }}
              >
                <p className="font-medium text-slate-900">{labels[at]}</p>
                {series.map((s) => (
                  <p key={s.name} className="mt-1 flex items-center gap-2 text-slate-700">
                    <span aria-hidden="true" className="h-1 w-3 rounded-full" style={{ background: s.color }} />
                    {s.name}
                    <span className="ml-auto pl-4 font-semibold text-slate-900 tabular-nums">{full(s.values[at])}</span>
                  </p>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </ChartCard>
  );
}

/** Parts of a whole. Plain counts, such as projects, pass `count`. */
export function DonutChart({ title, note, parts, count = false, className }: { title: string; note?: string; parts: Part[]; count?: boolean; className?: string }) {
  const { t } = useT();
  const [hover, setHover] = useState<number | null>(null);
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  const percent = (n: number) => `${Math.round((n / total) * 100)}%`;
  const radius = 62;
  const around = 2 * Math.PI * radius;
  const starts = parts.map((_, i) => parts.slice(0, i).reduce((sum, p) => sum + p.value, 0) / total);
  const on = hover === null ? undefined : parts[hover];

  const table = (
    <table className="w-full text-sm">
      <thead className="text-left text-xs">
        <tr>
          <th className="px-3 py-2">{t("Name")}</th>
          <th className="px-3 py-2 text-right">{t("Amount")}</th>
          <th className="px-3 py-2 text-right">%</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {parts.map((p) => (
          <tr key={p.name}>
            <td className="px-3 py-1.5">{p.name}</td>
            <td className="px-3 py-1.5 text-right tabular-nums">{count ? p.value : wholeTaka(p.value)}</td>
            <td className="px-3 py-1.5 text-right tabular-nums">{percent(p.value)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <ChartCard title={title} note={note} className={className} table={table}>
      {total <= 0 ? (
        <Empty />
      ) : (
        <>
          <div className="relative mx-auto size-44">
            <svg aria-hidden="true" viewBox="0 0 160 160" className="anim-fade size-full -rotate-90">
              {parts.map((p, i) => (
                <circle
                  key={p.name}
                  cx={80}
                  cy={80}
                  r={radius}
                  fill="none"
                  stroke={p.color}
                  strokeWidth={hover === i ? 26 : 21}
                  strokeDasharray={`${Math.max(1, (p.value / total) * around - (parts.length > 1 ? 2 : 0))} ${around}`}
                  strokeDashoffset={-starts[i] * around}
                  opacity={hover === null || hover === i ? 1 : 0.35}
                  className="transition-all duration-200"
                  onPointerEnter={() => setHover(i)}
                  onPointerLeave={() => setHover(null)}
                />
              ))}
            </svg>
            <div className="pointer-events-none absolute inset-0 grid place-content-center px-9 text-center">
              <span className="line-clamp-2 text-xs text-slate-600">{on?.name ?? t("Total")}</span>
              <span className="text-base font-bold text-brand-800 tabular-nums">{count ? (on?.value ?? total) : shortTaka(on?.value ?? total, t)}</span>
            </div>
          </div>
          <ul className="mt-4 space-y-0.5 text-sm">
            {parts.map((p, i) => (
              <li
                key={p.name}
                onPointerEnter={() => setHover(i)}
                onPointerLeave={() => setHover(null)}
                className={`flex items-center gap-2.5 rounded-lg px-2 py-1 ${hover === i ? "bg-slate-50" : ""}`}
              >
                <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ background: p.color }} />
                <span className="min-w-0 truncate text-slate-700">{p.name}</span>
                <span className="ml-auto shrink-0 font-medium tabular-nums">{count ? p.value : percent(p.value)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </ChartCard>
  );
}

/** A small line with no axis, under a figure that already says the number. */
export function Sparkline({ values, color }: { values: number[]; color: string }) {
  const low = Math.min(...values);
  const spread = Math.max(...values) - low || 1;
  const points = (values.length === 1 ? [values[0], values[0]] : values).map((v, i, all) => `${(i / (all.length - 1)) * 100} ${27 - ((v - low) / spread) * 24}`);
  return (
    <svg aria-hidden="true" viewBox="0 0 100 30" preserveAspectRatio="none" className="mt-4 block h-9 w-full">
      <path d={`M0 30L${points.join("L")}L100 30Z`} fill={color} fillOpacity={0.12} className="anim-fade" />
      <path d={`M${points.join("L")}`} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" className="anim-fade" />
    </svg>
  );
}
