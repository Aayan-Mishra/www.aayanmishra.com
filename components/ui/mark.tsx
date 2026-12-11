"use client";

import { useEffect, useRef } from "react";
import { MARK_PATH, MARK_START, markOutline, type MarkMotion } from "@/lib/mark-path";
import { cn } from "@/lib/utils";

export type MarkState = "idle" | "ambient" | "thinking" | "streaming";

/**
 * The assistant's mark: a soft, three-lobed ring.
 * It's drawn from a polar function so it can morph like liquid:
 *   thinking  -> lobes swirl, the outline ripples and the core wobbles
 *   streaming -> the same, calmer
 *   ambient   -> a slow turn (welcome screen)
 *   idle      -> eases back to its resting shape and stops
 */

type Motion = MarkMotion;

const MOTION: Record<MarkState, Motion> = {
  idle: { spin: 0, ripple: 0, core: 0, breathe: 0 },
  ambient: { spin: 0.35, ripple: 0, core: 0, breathe: 0 },
  streaming: { spin: 0.9, ripple: 0.025, core: 0.08, breathe: 0.015 },
  thinking: { spin: 2.1, ripple: 0.055, core: 0.15, breathe: 0.035 },
};

const KEYS = ["spin", "ripple", "core", "breathe"] as const;
const START = MARK_START;
const outline = markOutline;
const RESTING = MARK_PATH;

export function Mark({ state = "idle", className }: { state?: MarkState; className?: string }) {
  const path = useRef<SVGPathElement>(null);
  const live = useRef({ phase: START, t: 0, m: { ...MOTION.idle }, raf: 0 });

  useEffect(() => {
    const s = live.current;
    const target = MOTION[state];
    const settled = () => KEYS.every((k) => Math.abs(s.m[k] - target[k]) < 0.0005);
    if (state === "idle" && settled()) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const ease = 1 - Math.exp(-dt * 4); // smooth hand-off between states
      for (const k of KEYS) s.m[k] += (target[k] - s.m[k]) * ease;
      s.t += dt;
      s.phase += s.m.spin * dt;
      path.current?.setAttribute("d", outline(s.phase, s.t, s.m));
      if (state === "idle" && settled()) return;
      s.raf = requestAnimationFrame(tick);
    };
    s.raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(s.raf);
  }, [state]);

  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn("size-4", className)}>
      <path ref={path} d={RESTING} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}

/** Avatar used next to assistant messages. */
export function MarkAvatar({ state = "idle", className }: { state?: MarkState; className?: string }) {
  return (
    <div className={cn("grid size-7 shrink-0 place-items-center text-foreground", className)}>
      <Mark state={state} className="size-[22px]" />
    </div>
  );
}
