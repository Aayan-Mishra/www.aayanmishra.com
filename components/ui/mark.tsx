"use client";

import { useEffect, useRef, useState } from "react";
import { MARK_REST, MARK_START, markOutline, type MarkMotion } from "@/lib/mark-path";
import { cn } from "@/lib/utils";

export type MarkState = "idle" | "ambient" | "thinking" | "searching" | "writing" | "stopped" | "powering";

/**
 * The assistant's mark: a soft, three-lobed ring with a hole in the middle.
 * It's drawn from a polar function, so every state is the same shape and it flows between them:
 *   thinking  -> lobes swirl, the outline ripples and the hole wobbles
 *   searching -> the ring calms and the hole looks around, like it's reading
 *   writing   -> a softer shape with a steady wave running round the edge
 *   stopped   -> still, with the hole closed to a slit (cut short or failed)
 *   powering  -> spins up fast, like an engine starting (the hidden "wake up" reply)
 *   ambient   -> a slow turn (welcome screen)
 *   idle      -> eases back to its resting shape and stops
 */

const MOTION: Record<MarkState, MarkMotion> = {
  idle: MARK_REST,
  ambient: { ...MARK_REST, spin: 0.35 },
  thinking: { ...MARK_REST, spin: 2.1, ripple: 0.055, core: 0.15, breathe: 0.035, lobes: 0.22 },
  searching: { ...MARK_REST, spin: 0.3, lobes: 0.1, hole: 0.78, look: 2.4 },
  writing: { ...MARK_REST, spin: 0.7, ripple: 0.035, core: 0.05, breathe: 0.012, lobes: 0.12 },
  stopped: { ...MARK_REST, lobes: 0.12, hole: 1.12, open: 0.2 },
  powering: { ...MARK_REST, spin: 4.2, ripple: 0.03, core: 0.1, breathe: 0.05, lobes: 0.2 },
};

const KEYS = Object.keys(MARK_REST) as (keyof MarkMotion)[];
// a state with none of these settles into a still shape, so the animation can stop
const MOVING = ["spin", "ripple", "core", "breathe", "look"] as const;

export function Mark({ state = "idle", className }: { state?: MarkState; className?: string }) {
  const path = useRef<SVGPathElement>(null);
  const live = useRef({ phase: MARK_START, t: 0, m: { ...MOTION[state] }, raf: 0 });
  // drawn once in the first state; after that the animation owns the path
  const [first] = useState(() => markOutline(MARK_START, 0, MOTION[state]));

  useEffect(() => {
    const s = live.current;
    const target = MOTION[state];
    const still = MOVING.every((k) => target[k] === 0);
    const settled = () => KEYS.every((k) => Math.abs(s.m[k] - target[k]) < 0.0005);
    if (still && settled()) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      s.m = { ...target };
      path.current?.setAttribute("d", markOutline(s.phase, s.t, s.m));
      return;
    }

    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const ease = 1 - Math.exp(-dt * 4); // smooth hand-off between states
      for (const k of KEYS) s.m[k] += (target[k] - s.m[k]) * ease;
      s.t += dt;
      s.phase += s.m.spin * dt;
      path.current?.setAttribute("d", markOutline(s.phase, s.t, s.m));
      if (still && settled()) return;
      s.raf = requestAnimationFrame(tick);
    };
    s.raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(s.raf);
  }, [state]);

  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn("size-4", className)}>
      <path ref={path} d={first} fill="currentColor" fillRule="evenodd" />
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
