"use client";

// The picture size button in Bloom's chat box: it shows the size Odyssey Pro will make pictures at, and
// opens a ruler to pick another (4, 8 or 16 megapixels). The ruler is laid out like a measuring tape: a
// label above each size, a tick at each, smaller ticks between, and a line at the one picked.

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ImageUpscale } from "lucide-react";
import { useEffect, useRef, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { PICTURE_MP, type Megapixels } from "@/lib/picture-size";
import { cn } from "@/lib/utils";
import { ease } from "../ui/primitives";
import { setMegapixels, useMegapixels } from "./picture-size";

const LAST = PICTURE_MP.length - 1;
/** smaller ticks between two sizes */
const BETWEEN = 5;
const TICKS = LAST * (BETWEEN + 1);
const at = (i: number) => `${(i / LAST) * 100}%`;

export function SizePicker({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const mp = useMegapixels();
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  // closes when a click lands anywhere else, or on Escape (focus goes back to the button)
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) onOpenChange(false);
    };
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      onOpenChange(false);
      button.current?.focus();
    };
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [open, onOpenChange]);

  return (
    <div ref={wrap}>
      <button
        ref={button}
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Picture size: ${mp} megapixels`}
        title="Picture size"
        className={cn(
          "flex h-8 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-[13px] text-subtle transition-colors hover:bg-muted hover:text-foreground",
          open && "bg-muted text-foreground",
        )}
      >
        <ImageUpscale className="size-4" />
        <span className="tabular-nums">{mp} MP</span>
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="Picture size"
            initial={{ opacity: 0, y: 6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.18, ease }}
            style={{ transformOrigin: "0% 100%" }}
            // placed against the chat box's bottom row, so it lines up with the box's left edge
            className="absolute bottom-full left-0 z-20 mb-2 w-[22rem] max-w-full rounded-2xl border border-border bg-surface px-3 pt-3 pb-2.5 shadow-[0_16px_40px_-16px_rgba(0,0,0,0.3)]"
          >
            <div className="mb-3 flex items-baseline justify-between px-1 text-xs">
              <span className="font-medium text-foreground">Picture size</span>
              <span className="text-subtle">Odyssey Pro</span>
            </div>
            <Ruler value={mp} onChange={setMegapixels} />
            <p className="mt-2.5 px-1 text-[11px] leading-4 text-subtle">Larger pictures take longer to make. Videos keep their own size.</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Ruler({ value, onChange }: { value: Megapixels; onChange: (mp: Megapixels) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const index = Math.max(0, PICTURE_MP.indexOf(value));

  // focused when it opens, so the arrow keys work straight away
  useEffect(() => track.current?.focus({ preventScroll: true }), []);

  const pick = (i: number) => onChange(PICTURE_MP[Math.min(LAST, Math.max(0, i))]);

  // the size nearest the pointer, across the marked part of the track
  const fromPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    const inner = e.currentTarget.firstElementChild!.getBoundingClientRect();
    pick(Math.round(((e.clientX - inner.left) / inner.width) * LAST));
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
              ? LAST
              : null;
    if (next === null) return;
    e.preventDefault();
    pick(next);
  };

  return (
    <div>
      {/* a label above each size; clicking one picks it */}
      <div aria-hidden className="relative mx-5 mb-1.5 h-5">
        {PICTURE_MP.map((mp, i) => (
          <button
            key={mp}
            type="button"
            tabIndex={-1}
            onClick={() => pick(i)}
            style={{ left: at(i) }}
            className={cn(
              "absolute top-0 -translate-x-1/2 text-[13px] whitespace-nowrap tabular-nums transition-colors",
              i === index ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {mp} MP
          </button>
        ))}
      </div>
      <div
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label="Picture size"
        aria-valuemin={0}
        aria-valuemax={LAST}
        aria-valuenow={index}
        aria-valuetext={`${value} megapixels`}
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
          {Array.from({ length: TICKS + 1 }, (_, t) => {
            const major = t % (BETWEEN + 1) === 0;
            return (
              <span
                key={t}
                style={{ left: `${(t / TICKS) * 100}%` }}
                className={cn(
                  "absolute top-1/2 w-px -translate-x-1/2 -translate-y-1/2 rounded-full",
                  major ? "h-4 bg-muted-foreground/70" : "h-2 bg-subtle/60",
                )}
              />
            );
          })}
          <motion.div
            initial={false}
            animate={{ left: at(index) }}
            transition={reduce ? { duration: 0 } : { type: "spring", bounce: 0.15, duration: 0.35 }}
            className="absolute top-1/2 h-6 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground"
          >
            {/* the size, beside the line: to its left, or its right at the smallest size */}
            <span
              className={cn(
                "absolute top-1/2 -translate-y-1/2 bg-muted px-1.5 text-[13px] font-medium whitespace-nowrap text-foreground tabular-nums",
                index === 0 ? "left-full ml-0.5" : "right-full mr-0.5",
              )}
            >
              {value} MP
            </span>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
