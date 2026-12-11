"use client";

import { useSyncExternalStore } from "react";

export type ThemePref = "light" | "dark" | "system";
type Snapshot = { pref: ThemePref; dark: boolean };

const SERVER: Snapshot = { pref: "system", dark: false };
const listeners = new Set<() => void>();
let snap: Snapshot = SERVER;

const media = () => window.matchMedia("(prefers-color-scheme: dark)");
const resolve = (pref: ThemePref) => (pref === "system" ? media().matches : pref === "dark");

function apply(pref: ThemePref) {
  const dark = resolve(pref);
  document.documentElement.classList.toggle("dark", dark);
  snap = { pref, dark };
  listeners.forEach((l) => l());
}

if (typeof window !== "undefined") {
  let stored: ThemePref = "system";
  try {
    const t = localStorage.getItem("theme");
    if (t === "light" || t === "dark" || t === "system") stored = t;
  } catch {}
  snap = { pref: stored, dark: resolve(stored) };
  media().addEventListener("change", () => {
    if (snap.pref === "system") apply("system");
  });
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/**
 * Change theme with a circular reveal from (x, y) using the View Transitions API.
 * Falls back to an instant switch where unsupported or with reduced motion.
 */
export function setTheme(pref: ThemePref, origin?: { x: number; y: number }) {
  try {
    localStorage.setItem("theme", pref);
  } catch {}
  if (resolve(pref) === snap.dark) return apply(pref);

  const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!doc.startViewTransition || reduce) return apply(pref);

  const x = origin?.x ?? window.innerWidth - 40;
  const y = origin?.y ?? 40;
  const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const t = doc.startViewTransition(() => apply(pref));
  t.ready.then(() => {
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
      { duration: 550, easing: "cubic-bezier(0.2, 0.65, 0.3, 0.9)", pseudoElement: "::view-transition-new(root)" },
    );
  // the browser skips the transition (but still switches the theme) if the tab is hidden or
  // another transition starts: nothing to do then
  }).catch(() => {});
}

export function useTheme() {
  const s = useSyncExternalStore(subscribe, () => snap, () => SERVER);
  return { ...s, setTheme };
}
