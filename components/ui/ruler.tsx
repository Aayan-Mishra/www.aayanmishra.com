"use client";

// A slider laid out like a measuring tape: a label above each stop, a tick at each, smaller ticks
// between, and a line at the one picked, with its value beside it. Click, drag or use the arrow keys;
// it only lands on a stop.

import { motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { cn } from "@/lib/utils";

/** smaller ticks between two stops */
const BETWEEN = 5;

export function Ruler<T extends number>({
  stops,
  value,
  onChange,
  label,
  show,
  say,
  autoFocus,
}: {
  stops: readonly T[];
  value: T;
  onChange: (value: T) => void;
  /** what it sets, for screen readers */
  label: string;
  /** a stop as shown ("8 MP") */
  show: (value: T) => string;
  /** a stop as read out ("8 megapixels") */
  say: (value: T) => string;
  autoFocus?: boolean;
}) {
  const track = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const last = stops.length - 1;
  const ticks = last * (BETWEEN + 1);
  const index = Math.max(0, stops.indexOf(value));
  const at = (i: number) => `${(i / last) * 100}%`;

  useEffect(() => {
    if (autoFocus) track.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  const pick = (i: number) => onChange(stops[Math.min(last, Math.max(0, i))]);

  // the stop nearest the pointer, across the marked part of the track
  const fromPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    const inner = e.currentTarget.firstElementChild!.getBoundingClientRect();
    pick(Math.round(((e.clientX - inner.left) / inner.width) * last));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next =
      e.key === "ArrowRight" || e.key === "ArrowUp"
        ? index + 1
        : e.key === "ArrowLeft" || e.key === "ArrowDown"
          ? index - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? last
              : null;
    if (next === null) return;
    e.preventDefault();
    pick(next);
  };

  return (
    <div>
      {/* a label above each stop; clicking one picks it */}
      <div aria-hidden className="relative mx-5 mb-1.5 h-5">
        {stops.map((v, i) => (
          <button
            key={v}
            type="button"
            tabIndex={-1}
            onClick={() => pick(i)}
            style={{ left: at(i) }}
            className={cn(
              "absolute top-0 -translate-x-1/2 text-[13px] whitespace-nowrap tabular-nums transition-colors",
              i === index ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {show(v)}
          </button>
        ))}
      </div>
      <div
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={index}
        aria-valuetext={say(value)}
        onKeyDown={onKeyDown}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          fromPointer(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) fromPointer(e);
        }}
        className="relative h-11 cursor-pointer touch-none rounded-full border-2 border-border-strong bg-muted outline-none select-none transition-colors focus-visible:border-muted-foreground"
      >
        <div className="absolute inset-y-0 right-5 left-5">
          {Array.from({ length: ticks + 1 }, (_, t) => (
            <span
              key={t}
              style={{ left: `${(t / ticks) * 100}%` }}
              className={cn(
                "absolute top-1/2 w-px -translate-x-1/2 -translate-y-1/2 rounded-full",
                t % (BETWEEN + 1) === 0 ? "h-4 bg-muted-foreground/70" : "h-2 bg-subtle/60",
              )}
            />
          ))}
          <motion.div
            initial={false}
            animate={{ left: at(index) }}
            transition={reduce ? { duration: 0 } : { type: "spring", bounce: 0.15, duration: 0.35 }}
            className="absolute top-1/2 h-6 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground"
          >
            {/* the value, beside the line: to its left, or its right at the first stop */}
            <span
              className={cn(
                "absolute top-1/2 -translate-y-1/2 bg-muted px-1.5 text-[13px] font-medium whitespace-nowrap text-foreground tabular-nums",
                index === 0 ? "left-full ml-0.5" : "right-full mr-0.5",
              )}
            >
              {show(value)}
            </span>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
