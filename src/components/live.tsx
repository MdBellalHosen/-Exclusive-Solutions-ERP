"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/components/lang";
import { formatTaka } from "@/lib/money";

/** Fetches the page's figures again every 30 seconds while it is on screen. Open forms keep what was typed. */
export function LiveBadge({ dark = false }: { dark?: boolean }) {
  const { t } = useT();
  const router = useRouter();
  useEffect(() => {
    const refresh = () => document.visibilityState === "visible" && router.refresh();
    const timer = setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);
  return (
    <span
      title={t("This page updates itself every 30 seconds")}
      className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium ${dark ? "bg-black/35 text-white ring-1 ring-white/25" : "border border-green-200 bg-green-50 text-green-800"}`}
    >
      <span aria-hidden="true" className="relative flex size-2">
        <span className="anim-ping absolute inset-0 rounded-full bg-green-400" />
        <span className="relative size-2 rounded-full bg-green-500" />
      </span>
      {t("Live")}
    </span>
  );
}

/** An amount that counts up to its value, and again from the old value when a live update changes it. */
export function CountUp({ value }: { value: string }) {
  const [shown, setShown] = useState<string | null>(null);
  const last = useRef(0);
  useEffect(() => {
    const from = last.current;
    const to = Number(value);
    if (from === to || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const started = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const p = Math.min(1, Math.max(0, (now - started) / 900));
      if (p === 1) {
        last.current = to;
        setShown(null);
        return;
      }
      setShown(formatTaka(from + (to - from) * (1 - (1 - p) ** 3), { decimals: 0 }));
      frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);
  const exact = formatTaka(value, { decimals: 0 });
  return (
    <>
      <span aria-hidden="true">{shown ?? exact}</span>
      <span className="sr-only">{exact}</span>
    </>
  );
}
