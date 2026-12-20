"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { Pause, Play } from "lucide-react";
import { useT } from "@/components/lang";

const PHOTOS = ["slide-1", "slide-2", "slide-3", "slide-4", "slide-5"].map((name) => `/photos/${name}.webp`);
const SECONDS = 3;

/** Full-screen solar photos that fade into each other every three seconds, with a pause button. */
export function PhotoSlideshow() {
  const { t } = useT();
  const [current, setCurrent] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loaded, setLoaded] = useState(false);

  // The other photos load after the first has shown. People who ask for less motion start paused.
  useEffect(() => {
    setLoaded(true);
    setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => setCurrent((i) => (i + 1) % PHOTOS.length), SECONDS * 1000);
    return () => clearInterval(timer);
  }, [playing]);

  return (
    <>
      <div aria-hidden="true" className="absolute inset-0 overflow-hidden bg-brand-900">
        {PHOTOS.map(
          (src, i) =>
            (i === 0 || loaded) && (
              <div key={src} className={`absolute inset-0 transition-opacity duration-1000 ease-in-out ${i === current ? "opacity-100" : "opacity-0"}`}>
                <Image src={src} alt="" fill unoptimized priority={i === 0} loading={i === 0 ? undefined : "eager"} sizes="100vw" className={`object-cover ${i === current ? "anim-drift" : ""}`} />
              </div>
            ),
        )}
        <div className="absolute inset-0 bg-gradient-to-b from-brand-900/70 via-brand-900/60 to-brand-900/85" />
      </div>
      <div className="absolute right-5 bottom-5 z-10 flex items-center gap-3">
        <span aria-hidden="true" className="flex gap-1.5">
          {PHOTOS.map((src, i) => (
            <span key={src} className={`h-1.5 rounded-full transition-all duration-500 ${i === current ? "w-6 bg-amber-400" : "w-1.5 bg-white/50"}`} />
          ))}
        </span>
        <button
          type="button"
          onClick={() => setPlaying(!playing)}
          aria-label={playing ? t("Pause the photos") : t("Play the photos")}
          className="grid size-10 place-items-center rounded-full bg-black/45 text-white ring-1 ring-white/25 transition hover:bg-black/65"
        >
          {playing ? <Pause aria-hidden="true" className="size-4" /> : <Play aria-hidden="true" className="size-4" />}
        </button>
      </div>
    </>
  );
}
