// The picture size the visitor picked in the chat box (size-picker.tsx). It's kept in this browser, and
// read when an Odyssey Pro picture starts (image-store.ts).

import { useSyncExternalStore } from "react";
import { DEFAULT_MP, isMegapixels, type Megapixels } from "@/lib/picture-size";

const KEY = "picture-mp";

let current: Megapixels | null = null;
const listeners = new Set<() => void>();

export function getMegapixels(): Megapixels {
  if (current === null) {
    let saved: unknown = null;
    try {
      saved = Number(localStorage.getItem(KEY));
    } catch {
      // storage is off: the default it is
    }
    current = isMegapixels(saved) ? saved : DEFAULT_MP;
  }
  return current;
}

export function setMegapixels(mp: Megapixels) {
  if (mp === current) return;
  current = mp;
  try {
    localStorage.setItem(KEY, String(mp));
  } catch {
    // kept for this visit only
  }
  listeners.forEach((l) => l());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export const useMegapixels = () => useSyncExternalStore(subscribe, getMegapixels, () => DEFAULT_MP);
