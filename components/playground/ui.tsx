"use client";

// Small pieces the Playground's pages share: chips, a menu that opens above its button, and a gallery
// tile for Explore's examples (a picture, or a video that plays while it's on screen).

import { useReducedMotion } from "motion/react";
import { Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { Item } from "./data";

export const chip =
  "inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";

/** A button with a menu that opens above it (the composer sits at the bottom of the screen), or below. */
export function Menu({
  label,
  button,
  children,
  className,
  outer,
  side = "up",
  align = "left",
}: {
  label: string;
  button: React.ReactNode;
  children: (close: () => void) => React.ReactNode;
  className?: string;
  /** classes for the box round the button, for placing it */
  outer?: string;
  side?: "up" | "down";
  /** which edge of the button it lines up with */
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <div ref={ref} className={cn("relative", outer)}>
      <button type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen((o) => !o)} className={cn(chip, open && "bg-muted text-foreground", className)}>
        {button}
      </button>
      {open && (
        <div className={cn("absolute z-30 min-w-56 rounded-2xl border border-border bg-background p-1.5 text-left shadow-xl", side === "up" ? "bottom-full mb-2" : "top-full mt-2", align === "left" ? "left-0" : "right-0")}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

export function MenuItem({
  active,
  onClick,
  icon,
  title,
  note,
  submit,
}: {
  active?: boolean;
  onClick?: () => void;
  icon?: React.ReactNode;
  title: string;
  note?: string;
  /** it sends the form it's in */
  submit?: boolean;
}) {
  return (
    <button
      type={submit ? "submit" : "button"}
      onClick={onClick}
      className={cn(
        "flex w-full items-start gap-2.5 rounded-xl px-3 py-2 text-left transition-colors",
        active ? "bg-muted" : "hover:bg-muted/60",
      )}
    >
      {icon && <span className="mt-0.5 text-muted-foreground">{icon}</span>}
      <span>
        <span className="block text-sm">{title}</span>
        {note && <span className="block text-xs text-subtle">{note}</span>}
      </span>
    </button>
  );
}

/** Only one example plays its sound at a time: turning one up turns the others down. */
const SOUND = "odyssey-explore-sound";

/** An example video: muted, looping while at least half of it is on screen (or, for people who'd
 *  rather not have motion, while it's pointed at), with a button for its sound. */
function Clip({ item }: { item: Item }) {
  const ref = useRef<HTMLVideoElement>(null);
  const reduce = useReducedMotion();
  const [muted, setMuted] = useState(true);
  useEffect(() => {
    const v = ref.current;
    if (!v || reduce) return;
    const seen = new IntersectionObserver(([e]) => (e.isIntersecting ? void v.play().catch(() => {}) : v.pause()), { threshold: 0.5 });
    seen.observe(v);
    return () => seen.disconnect();
  }, [reduce]);
  useEffect(() => {
    const other = (e: Event) => (e as CustomEvent<string>).detail !== item.id && setMuted(true);
    window.addEventListener(SOUND, other);
    return () => window.removeEventListener(SOUND, other);
  }, [item.id]);
  const toggle = () => {
    const v = ref.current;
    if (muted) {
      window.dispatchEvent(new CustomEvent(SOUND, { detail: item.id }));
      void v?.play().catch(() => {});
    }
    setMuted(!muted);
  };
  return (
    <>
      <video
        ref={ref}
        src={item.video}
        poster={item.src}
        muted={muted}
        loop
        playsInline
        preload="none"
        aria-label={item.request}
        onMouseEnter={reduce ? () => void ref.current?.play().catch(() => {}) : undefined}
        onMouseLeave={reduce ? () => ref.current?.pause() : undefined}
        className="size-full object-cover"
      />
      <button
        type="button"
        aria-label={muted ? "Play its sound" : "Mute"}
        aria-pressed={!muted}
        onClick={toggle}
        className="absolute top-2.5 left-2.5 flex size-7 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-sm transition-colors hover:bg-black/75"
      >
        {muted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
      </button>
    </>
  );
}

/** A gallery tile: the picture, its title, and "Try this", which puts its request in the prompt bar
 *  (always showing on a phone, where nothing can be pointed at). */
export function Tile({ item, onTry, className, style }: { item: Item; onTry?: (request: string) => void; className?: string; style?: React.CSSProperties }) {
  return (
    <div className={cn("group relative overflow-hidden rounded-2xl bg-muted", className)} style={style}>
      {item.video ? (
        <Clip item={item} />
      ) : (
        <img src={item.src} alt={item.request} loading="lazy" className="size-full object-cover transition-transform duration-700 group-hover:scale-[1.02]" />
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/70 to-transparent" />
      <div className="pointer-events-none absolute right-3.5 bottom-3 left-3.5">
        <p className="truncate text-sm font-medium text-white">{item.title}</p>
        <p className="line-clamp-1 text-xs text-white/70">{item.request}</p>
      </div>
      {onTry && (
        <button
          type="button"
          onClick={() => onTry(item.request)}
          className="absolute top-2.5 right-2.5 rounded-full bg-black/55 px-2.5 py-1 text-xs font-medium text-white backdrop-blur-sm transition-opacity focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
        >
          Try this
        </button>
      )}
    </div>
  );
}
