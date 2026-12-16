"use client";

// Small pieces the Playground's pages share: chips, a menu that opens above its button, and a gallery
// tile for Explore's examples.

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { Item } from "./data";

export const chip =
  "inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";

/** A button with a menu that opens above it (the composer sits at the bottom of the screen). */
export function Menu({
  label,
  button,
  children,
  className,
}: {
  label: string;
  button: React.ReactNode;
  children: (close: () => void) => React.ReactNode;
  className?: string;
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
    <div ref={ref} className="relative">
      <button type="button" aria-label={label} aria-expanded={open} onClick={() => setOpen((o) => !o)} className={cn(chip, open && "bg-muted text-foreground", className)}>
        {button}
      </button>
      {open && (
        <div className="absolute bottom-full left-0 z-30 mb-2 min-w-56 rounded-2xl border border-border bg-background p-1.5 shadow-xl">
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
}: {
  active?: boolean;
  onClick: () => void;
  icon?: React.ReactNode;
  title: string;
  note?: string;
}) {
  return (
    <button
      type="button"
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

/** A gallery tile: the picture, its title, and "Try this", which puts its request in the prompt bar
 *  (always showing on a phone, where nothing can be pointed at). */
export function Tile({ item, onTry, className, style }: { item: Item; onTry?: (request: string) => void; className?: string; style?: React.CSSProperties }) {
  return (
    <div className={cn("group relative overflow-hidden rounded-2xl bg-muted", className)} style={style}>
      <img src={item.src} alt={item.request} loading="lazy" className="size-full object-cover transition-transform duration-700 group-hover:scale-[1.02]" />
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
