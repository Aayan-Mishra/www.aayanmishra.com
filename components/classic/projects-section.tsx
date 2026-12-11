"use client";

// Regular mode's Projects section: the project cards in a carousel that loops, so the section
// stays one row tall however many projects there are. Two cards show at a time (one on phones).
// It moves on by itself every few seconds, and holds still while the pointer or keyboard focus
// is on it, while it's off screen or the tab is hidden, and for visitors who prefer reduced motion.
//
// How the loop works: only the visible cards plus one spare are rendered, from a position that
// counts up forever (wrapped onto the project list). A step slides the row by one card, then
// shifts the position and puts the row back in the same instant, so it never visibly rewinds.

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { profile, type Project } from "@/lib/portfolio";
import { cn } from "@/lib/utils";
import { LinkRow, ProjectImage, Tags } from "../chat/card-parts";
import { ProjectOpener } from "../project-modal";
import { Mark } from "../ui/mark";
import { BlurFade } from "../ui/primitives";

const GAP = 16; // px between cards (gap-4)
const INTERVAL = 3500; // ms before it moves on by itself
const SLIDE = 650; // ms a step takes
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

const mod = (a: number, n: number) => ((a % n) + n) % n;

function useMedia(query: string, serverValue: boolean) {
  return useSyncExternalStore(
    (onChange) => {
      const m = window.matchMedia(query);
      m.addEventListener("change", onChange);
      return () => m.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => serverValue,
  );
}

function ProjectCard({ p, onAskAI }: { p: Project; onAskAI: (prompt: string) => void }) {
  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-surface transition-[border-color,box-shadow] duration-300 hover:border-border-strong hover:shadow-[0_16px_40px_-24px_rgba(0,0,0,0.35)]">
      <ProjectOpener p={p} />
      <ProjectImage p={p} className="aspect-[16/9] border-b border-border" />
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="truncate font-medium">{p.name}</h3>
          <span className="shrink-0 text-xs text-subtle">{p.period}</span>
        </div>
        {/* fixed heights, so the row doesn't change height as different cards come round */}
        <p className="mt-1.5 line-clamp-3 min-h-[4.5rem] text-sm leading-6 text-muted-foreground">{p.summary}</p>
        <div className="mt-4 h-[22px] overflow-hidden">
          <Tags tags={p.tags} />
        </div>
        <div className="mt-auto flex items-center justify-between gap-3 pt-5">
          <LinkRow links={p.links} />
          <button
            onClick={() => onAskAI(`Tell me about ${p.name}`)}
            className="relative z-10 inline-flex shrink-0 items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs text-muted-foreground opacity-100 transition hover:border-border-strong hover:text-foreground sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
          >
            <Mark className="size-3" /> Ask {profile.agent}
          </button>
        </div>
      </div>
    </article>
  );
}

const cardWidth = "w-full shrink-0 sm:w-[calc((100%-16px)/2)]";

export function ProjectsSection({ projects, onAskAI }: { projects: Project[]; onAskAI: (prompt: string) => void }) {
  const n = projects.length;
  const wide = useMedia("(min-width: 640px)", true);
  const reduceMotion = useMedia("(prefers-reduced-motion: reduce)", false);
  const perView = wide ? 2 : 1;
  const loops = n > 2; // two or fewer always fit, so they just sit side by side

  const [pos, setPos] = useState(0); // first visible card; counts up/down forever
  const track = useRef<HTMLDivElement>(null);
  const moving = useRef(false);

  // what holds the carousel still
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [onScreen, setOnScreen] = useState(false);
  const [tabVisible, setTabVisible] = useState(true);
  const paused = hovered || focused || !onScreen || !tabVisible || reduceMotion;

  const go = useCallback(
    async (dir: 1 | -1) => {
      const el = track.current;
      const first = el?.firstElementChild as HTMLElement | null;
      if (!el || !first || moving.current) return;
      moving.current = true;
      const step = first.offsetWidth + GAP;
      const slide = (from: number, to: number) =>
        el.animate([{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }], {
          duration: reduceMotion ? 0 : SLIDE,
          easing: EASE,
        }).finished;
      try {
        if (dir === 1) {
          el.style.transform = `translateX(${-step}px)`; // where the slide ends, so nothing jumps after it
          await slide(0, -step);
          flushSync(() => setPos((p) => p + 1));
          el.style.transform = "";
        } else {
          flushSync(() => setPos((p) => p - 1)); // the previous card is now first, just off to the left
          el.style.transform = "";
          await slide(-step, 0);
        }
      } finally {
        moving.current = false;
      }
    },
    [reduceMotion],
  );

  // Moves on by itself. A pause keeps the time already waited, so the wait (and the progress dot,
  // which pauses with it) picks up where it left off; every step starts a fresh wait.
  const waited = useRef(0);
  useEffect(() => {
    waited.current = 0;
  }, [pos]);
  useEffect(() => {
    if (!loops || paused) return;
    const since = performance.now();
    const t = setTimeout(() => go(1), Math.max(0, INTERVAL - waited.current));
    return () => {
      clearTimeout(t);
      waited.current += performance.now() - since;
    };
  }, [loops, paused, pos, go]);

  const section = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = section.current;
    if (!el) return;
    // on screen = at least 40% visible (isIntersecting alone would stay true down to the last pixel)
    const io = new IntersectionObserver(([e]) => setOnScreen(e.intersectionRatio >= 0.4), { threshold: [0, 0.4] });
    io.observe(el);
    const onVisibility = () => setTabVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // swipe on touch screens
  const touchX = useRef<number | null>(null);

  if (!loops) {
    return (
      <div className="grid gap-4 sm:grid-cols-2">
        {projects.map((p, i) => (
          <BlurFade inView delay={i * 0.08} key={p.slug}>
            <ProjectCard p={p} onAskAI={onAskAI} />
          </BlurFade>
        ))}
      </div>
    );
  }

  const active = mod(pos, n);
  // the visible cards plus one spare to slide in
  const slots = Array.from({ length: 3 }, (_, i) => pos + i);

  return (
    <BlurFade inView>
      <div
        ref={section}
        role="region"
        aria-roledescription="carousel"
        aria-label="Projects"
        onPointerEnter={(e) => e.pointerType === "mouse" && setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        // Only keyboard focus pauses it. Clicking an arrow also focuses that button, and pausing
        // for that would leave it stuck until the visitor clicked somewhere else.
        onFocus={(e) => setFocused(e.target.matches(":focus-visible"))}
        onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFocused(false)}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") go(1);
          if (e.key === "ArrowLeft") go(-1);
        }}
      >
        <div
          // the padding (cancelled by negative margins) leaves room for the cards' hover shadow;
          // touch-pan-y lets a sideways swipe reach the handlers below while vertical scrolling still works
          className="-mx-4 -mt-2 -mb-8 touch-pan-y overflow-hidden px-4 pt-2 pb-8"
          onPointerDown={(e) => {
            if (e.pointerType !== "mouse") touchX.current = e.clientX;
          }}
          onPointerUp={(e) => {
            if (touchX.current === null) return;
            const dx = e.clientX - touchX.current;
            touchX.current = null;
            if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
          }}
          onPointerCancel={() => (touchX.current = null)}
        >
          <div ref={track} className="flex gap-4 will-change-transform">
            {slots.map((k, i) => {
              const p = projects[mod(k, n)];
              const offScreen = i >= perView;
              return (
                <div
                  key={k}
                  className={cn(cardWidth, "flex")}
                  aria-hidden={offScreen || undefined}
                  inert={offScreen}
                  role="group"
                  aria-roledescription="slide"
                  aria-label={`${mod(k, n) + 1} of ${n}`}
                >
                  <div className="w-full">
                    <ProjectCard p={p} onAskAI={onAskAI} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between">
          <div className="flex items-center gap-1.5" aria-hidden>
            {projects.map((p, i) => (
              <span
                key={p.slug}
                className={cn(
                  "relative h-1.5 overflow-hidden rounded-full bg-border transition-[width] duration-500 ease-out",
                  i === active ? "w-6" : "w-1.5",
                )}
              >
                {i === active && (
                  // fills up while it waits to move on; holds still with the carousel
                  <span
                    key={pos}
                    className="absolute inset-0 origin-left rounded-full bg-foreground/70"
                    // separate properties, not the `animation` shorthand: React warns when a shorthand
                    // and one of its parts (the play state, which changes) are set together
                    style={{
                      animationName: reduceMotion ? "none" : "carousel-fill",
                      animationDuration: `${INTERVAL}ms`,
                      animationTimingFunction: "linear",
                      animationFillMode: "forwards",
                      animationPlayState: paused ? "paused" : "running",
                    }}
                  />
                )}
              </span>
            ))}
          </div>
          <span className="sr-only" aria-live="polite">
            {`Showing ${projects[active].name}${perView > 1 ? ` and ${projects[mod(active + 1, n)].name}` : ""}, ${active + 1} of ${n}`}
          </span>
          <div className="flex gap-1">
            {[
              { dir: -1 as const, Icon: ChevronLeft, label: "Previous project" },
              { dir: 1 as const, Icon: ChevronRight, label: "Next project" },
            ].map(({ dir, Icon, label }) => (
              <button
                key={dir}
                aria-label={label}
                onClick={() => go(dir)}
                className="grid size-8 place-items-center rounded-full border border-border text-muted-foreground transition hover:bg-muted hover:text-foreground"
              >
                <Icon className="size-4" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </BlurFade>
  );
}
