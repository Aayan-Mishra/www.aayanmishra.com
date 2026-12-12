"use client";

import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

const OPEN_DELAY = 280;
const CLOSE_DELAY = 120;
const GAP = 10;
const EDGE = 12;
const MAX_WIDTH = 340;
const MAX_HEIGHT = 300;

export type PreviewImage = { src: string; width: number; height: number };
type Pos = { top: number; left: number; width: number; side: "below" | "above" };

const noop = () => () => {};
const useIsClient = () => useSyncExternalStore(noop, () => true, () => false);

/**
 * Shows a picture in a small rounded card while the mouse rests on its children (or keyboard focus is
 * inside them), opening and moving like the glossary previews. The card is only a picture: it ignores
 * the pointer, so it never covers a link underneath. Touch shows nothing; a tap follows the link.
 */
export function HoverPreview({ image, children }: { image?: PreviewImage; children: React.ReactNode }) {
  const isClient = useIsClient();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<Pos | null>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const show = (delay = 0) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), delay);
  };
  const hide = (delay = 0) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(false), delay);
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const place = useCallback(() => {
    const a = anchorRef.current;
    if (!a || !image) return;
    const r = a.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const aspect = image.width / image.height;
    const width = Math.min(MAX_WIDTH, MAX_HEIGHT * aspect, vw - EDGE * 2);
    const height = width / aspect;
    const left = Math.min(Math.max(r.left, EDGE), vw - width - EDGE);
    const fitsBelow = r.bottom + GAP + height + EDGE <= vh;
    const side = fitsBelow || r.top < vh - r.bottom ? "below" : "above";
    setPos({ top: side === "below" ? r.bottom + GAP : r.top - GAP - height, left, width, side });
  }, [image]);

  useLayoutEffect(() => {
    if (open) place();
  }, [open, place]);

  // follow the item while open; close on Escape
  useEffect(() => {
    if (!open) return;
    let raf = 0;
    const onMove = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(place);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, place]);

  if (!image) return <>{children}</>;

  return (
    <div
      ref={anchorRef}
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        // start loading during the open delay, so the picture is there when the card appears
        new Image().src = image.src;
        show(open ? 0 : OPEN_DELAY);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse") hide(CLOSE_DELAY);
      }}
      onPointerDown={() => hide()}
      onFocus={(e) => {
        if ((e.target as HTMLElement).matches(":focus-visible")) show();
      }}
      onBlur={() => hide()}
    >
      {children}
      {isClient &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div
                aria-hidden
                initial={{ opacity: 0, scale: 0.96, y: pos?.side === "above" ? 4 : -4, filter: "blur(4px)" }}
                animate={{ opacity: 1, scale: 1, y: 0, filter: "blur(0px)" }}
                exit={{ opacity: 0, scale: 0.97, filter: "blur(4px)", transition: { duration: 0.14 } }}
                transition={{ type: "spring", bounce: 0.16, duration: 0.42 }}
                className="overflow-hidden rounded-2xl border border-border bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.05),0_18px_48px_-14px_rgba(0,0,0,0.28)] dark:shadow-[0_18px_48px_-14px_rgba(0,0,0,0.8)]"
                style={{
                  position: "fixed",
                  zIndex: 60,
                  pointerEvents: "none",
                  width: pos?.width ?? MAX_WIDTH,
                  top: pos?.top ?? -9999,
                  left: pos?.left ?? -9999,
                  visibility: pos ? "visible" : "hidden",
                  transformOrigin: pos?.side === "above" ? "24px 100%" : "24px 0px",
                }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={image.src} alt="" width={image.width} height={image.height} decoding="async" className="block h-auto w-full" />
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </div>
  );
}
