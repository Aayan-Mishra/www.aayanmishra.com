"use client";

// Explore: a banner that turns over every few seconds, then examples of what Odyssey Pro has made, with
// filters, in rows where each picture is the same height and the row fills the width. "Try this" puts an
// example's request in the prompt bar.

import { useReducedMotion } from "motion/react";
import { Pause, Play } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { ITEMS, byId, rows, type Item, type Skill } from "./data";
import { Tile } from "./ui";

/** What a banner's button does: start writing, start a video, or open your Library. */
export type BannerAction = "start" | "video" | "library";

const SLIDES: { media: string; eyebrow: string; title: string; body: string; cta: string; action: BannerAction }[] = [
  {
    media: "bakery",
    eyebrow: "ODYSSEY PRO · ALPHA",
    title: "Pictures and videos that do what you asked.",
    body: "Words spelled right, the right number of things, each in its place.",
    cta: "Start creating",
    action: "start",
  },
  {
    media: "rooftop-party",
    eyebrow: "VIDEO WITH SOUND",
    title: "Five seconds, with a sound of its own.",
    body: "Ask for a video, or leave it on Auto and Odyssey Pro picks a picture or a video for you.",
    cta: "Make a video",
    action: "video",
  },
  {
    media: "taxis",
    eyebrow: "YOUR LIBRARY",
    title: "Everything you make is kept.",
    body: "Saved to a Library only you can see. Pictures download at full size, 16 megapixels.",
    cta: "Open your Library",
    action: "library",
  },
];
const SLIDE_MS = 7000;

function Banner({ onAction }: { onAction: (a: BannerAction) => void }) {
  const reduce = useReducedMotion();
  const [at, setAt] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (paused || reduce) return;
    const t = setTimeout(() => setAt((i) => (i + 1) % SLIDES.length), SLIDE_MS);
    return () => clearTimeout(t);
  }, [at, paused, reduce]);
  return (
    <section aria-roledescription="carousel" aria-label="What Odyssey Pro does" className="relative h-72 overflow-hidden rounded-3xl border border-border bg-black sm:h-80">
      {SLIDES.map((s, i) => {
        const item = byId(s.media);
        return (
          <div key={s.media} aria-hidden={i !== at} className={cn("absolute inset-0 transition-opacity duration-700", i === at ? "opacity-100" : "opacity-0")}>
            {item.video && i === at && !reduce ? (
              <video src={item.video} poster={item.src} autoPlay muted loop playsInline className="size-full object-cover" />
            ) : (
              <img src={item.src} alt="" className="size-full object-cover" />
            )}
            <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/45 to-black/0" />
            <div className="absolute inset-y-0 left-0 flex max-w-xl flex-col justify-center px-7 sm:px-10">
              <p className="font-mono text-[11px] tracking-[0.25em] text-white/65">{s.eyebrow}</p>
              <h2 className="mt-3 text-2xl leading-tight font-semibold tracking-tight text-white sm:text-[34px]">{s.title}</h2>
              <p className="mt-2.5 text-sm leading-6 text-white/75 sm:text-[15px]">{s.body}</p>
              <button
                type="button"
                tabIndex={i === at ? 0 : -1}
                onClick={() => onAction(s.action)}
                className="mt-5 w-fit rounded-full bg-white px-4 py-2 text-sm font-medium text-black transition-opacity hover:opacity-90"
              >
                {s.cta}
              </button>
            </div>
          </div>
        );
      })}
      <div className="absolute bottom-5 left-1/2 flex -translate-x-1/2 gap-2">
        {SLIDES.map((s, i) => (
          <button key={s.media} type="button" aria-label={`Slide ${i + 1}`} aria-current={i === at} onClick={() => setAt(i)} className="py-2">
            <span className="block h-0.5 w-10 overflow-hidden rounded-full bg-white/30">
              <span
                key={`${at}-${paused}`}
                className={cn("block h-full bg-white", i < at && "w-full", i > at && "w-0")}
                style={i === at ? (paused || reduce ? { width: "100%" } : { animation: `slide-fill ${SLIDE_MS}ms linear forwards` }) : undefined}
              />
            </span>
          </button>
        ))}
      </div>
      <button
        type="button"
        aria-label={paused ? "Play" : "Pause"}
        onClick={() => setPaused((p) => !p)}
        className="absolute right-4 bottom-4 flex size-9 items-center justify-center rounded-full border border-white/20 bg-black/40 text-white backdrop-blur-sm transition-colors hover:bg-black/60"
      >
        {paused ? <Play className="size-3.5 fill-current" /> : <Pause className="size-3.5 fill-current" />}
      </button>
      <style>{`@keyframes slide-fill { from { width: 0 } to { width: 100% } }`}</style>
    </section>
  );
}

const FILTERS: { id: "all" | "video" | Skill; label: string }[] = [
  { id: "all", label: "All" },
  { id: "video", label: "Videos" },
  { id: "words", label: "Exact words" },
  { id: "counting", label: "Counting" },
  { id: "position", label: "Where things go" },
  { id: "style", label: "Styles" },
  { id: "product", label: "Products" },
  { id: "people", label: "People" },
];

function matches(item: Item, filter: string, query: string) {
  const f = filter === "all" || (filter === "video" ? !!item.video : item.skills.includes(filter as Skill));
  const q = !query || `${item.title} ${item.request}`.toLowerCase().includes(query.toLowerCase());
  return f && q;
}

export function Explore({ query, onTry, onAction }: { query: string; onTry: (request: string) => void; onAction: (a: BannerAction) => void }) {
  const [filter, setFilter] = useState<string>("all");
  const shown = useMemo(() => ITEMS.filter((i) => matches(i, filter, query)), [filter, query]);
  const grid = useMemo(() => rows(shown, 3.3), [shown]);
  return (
    <div>
      <Banner onAction={onAction} />
      <h2 className="mt-8 text-sm font-semibold tracking-tight">Made with Odyssey Pro</h2>
      <p className="mt-0.5 text-sm text-muted-foreground">A few things it has made, and what was asked for. Try any of them.</p>
      <div role="tablist" aria-label="Show" className="mt-4 mb-4 flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={cn(
              "h-8 shrink-0 rounded-full px-3.5 text-sm transition-colors",
              filter === f.id ? "bg-foreground text-background" : "bg-muted text-muted-foreground hover:text-foreground",
            )}
          >
            {f.label}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="py-16 text-center text-sm text-subtle">Nothing matches {query ? `“${query}”` : "that"} yet.</p>
      ) : (
        <div className="space-y-3">
          {grid.map((row, r) => (
            <div key={r} className="flex flex-col gap-3 sm:flex-row">
              {row.map((item) => {
                const ratio = item.w / item.h;
                // a short last row keeps its natural size instead of stretching to the full width
                const lone = r === grid.length - 1 && row.reduce((s, i) => s + i.w / i.h, 0) < 2;
                return (
                  <Tile
                    key={item.id}
                    item={item}
                    onTry={onTry}
                    className={cn("basis-auto sm:basis-0", lone && "sm:max-w-[30%]")}
                    style={{ flexGrow: ratio, aspectRatio: `${item.w} / ${item.h}` }}
                  />
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
