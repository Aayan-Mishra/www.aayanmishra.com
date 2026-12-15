"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Download, X } from "lucide-react";
import {
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { ease } from "./primitives";

const noop = () => () => {};

type Props = {
  open: boolean;
  onClose: () => void;
  src: string;
  alt: string;
  /** Drawn over the picture in the same place, so it zooms with it (Stallion's boxes). */
  overlay?: ReactNode;
  caption?: ReactNode;
  download?: { href: string; filename: string };
};

let openViewers = 0;

/** Whether a picture is open full size, so a dialog underneath can leave the keys to it. */
export const viewingPicture = () => openViewers > 0;

/**
 * A picture opened full size over the page, for a closer look. Clicking the picture zooms in where
 * you clicked, and moving around looks across it; click again, press Escape or click outside to go back.
 */
export function ImageViewer(props: Props) {
  const isClient = useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
  useEffect(() => {
    if (!props.open) return;
    openViewers += 1;
    return () => {
      openViewers -= 1;
    };
  }, [props.open]);
  if (!isClient) return null;
  return createPortal(
    <AnimatePresence>
      {props.open && <Viewer key="viewer" {...props} />}
    </AnimatePresence>,
    document.body,
  );
}

/** Where the pointer is over `box`, as a CSS transform-origin. */
function originAt(e: { clientX: number; clientY: number }, box: DOMRect) {
  const x = Math.min(
    100,
    Math.max(0, ((e.clientX - box.left) / box.width) * 100),
  );
  const y = Math.min(
    100,
    Math.max(0, ((e.clientY - box.top) / box.height) * 100),
  );
  return `${x}% ${y}%`;
}

function Viewer({ onClose, src, alt, overlay, caption, download }: Props) {
  const still = useReducedMotion();
  const root = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLImageElement>(null);
  const [zoom, setZoom] = useState<number | null>(null);
  const [origin, setOrigin] = useState("50% 50%");

  // Escape closes; Tab stays inside; focus goes back where it was afterwards
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeButton.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        onClose();
      }
      // the page's own shortcuts ("/" to type) would reach past the viewer
      if (e.key === "/") e.stopImmediatePropagation();
      if (e.key === "Tab" && root.current) {
        const focusable = [
          ...root.current.querySelectorAll<HTMLElement>("a[href], button"),
        ];
        const i = focusable.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        focusable[
          (i + (e.shiftKey ? -1 : 1) + focusable.length) % focusable.length
        ]?.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      before?.focus?.({ preventScroll: true });
    };
  }, [onClose]);

  const toggleZoom = (e: MouseEvent) => {
    e.stopPropagation();
    if (zoom) return setZoom(null);
    const img = picture.current;
    const box = frame.current?.getBoundingClientRect();
    if (!img || !box) return;
    // at least twice as big, more when the file has the pixels for it
    setOrigin(originAt(e, box));
    setZoom(Math.min(3, Math.max(2, img.naturalWidth / box.width)));
  };

  const look = (e: PointerEvent) => {
    if (zoom && frame.current)
      setOrigin(originAt(e, frame.current.getBoundingClientRect()));
  };

  return (
    <div
      ref={root}
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      className="fixed inset-0 z-[110] grid place-items-center p-4 sm:p-10"
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/80 backdrop-blur-[3px]"
      />
      <motion.figure
        initial={still ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={
          still
            ? { opacity: 0 }
            : { opacity: 0, scale: 0.97, transition: { duration: 0.15 } }
        }
        transition={{ duration: 0.3, ease }}
        className="relative flex max-w-full flex-col items-center gap-3"
      >
        <div
          ref={frame}
          onClick={toggleZoom}
          onPointerMove={look}
          className="relative overflow-hidden rounded-xl bg-black shadow-[0_30px_80px_-20px_rgba(0,0,0,0.6)]"
          style={{
            cursor: zoom ? "zoom-out" : "zoom-in",
            touchAction: zoom ? "none" : "auto",
          }}
        >
          <div
            className="relative"
            style={{
              transform: zoom ? `scale(${zoom})` : "none",
              transformOrigin: origin,
              transition: still
                ? "none"
                : "transform 0.35s cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={picture}
              src={src}
              alt={alt}
              draggable={false}
              className="block h-auto max-h-[calc(100dvh-9rem)] w-auto max-w-[calc(100vw-2rem)] select-none sm:max-w-[calc(100vw-5rem)]"
            />
            {overlay}
          </div>
        </div>
        {caption && (
          <figcaption className="max-w-[min(640px,calc(100vw-2rem))] text-center text-xs leading-5 text-white/70">
            {caption}
          </figcaption>
        )}
      </motion.figure>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="absolute top-3 right-3 flex gap-2"
      >
        {download && (
          <a
            href={download.href}
            download={download.filename}
            aria-label="Save image"
            title="Save"
            className="grid size-9 place-items-center rounded-full bg-white/10 text-white backdrop-blur transition hover:bg-white/20"
          >
            <Download className="size-4" />
          </a>
        )}
        <button
          ref={closeButton}
          type="button"
          onClick={onClose}
          aria-label="Close"
          title="Close (Esc)"
          className="grid size-9 place-items-center rounded-full bg-white/10 text-white backdrop-blur transition hover:bg-white/20"
        >
          <X className="size-4" />
        </button>
      </motion.div>
    </div>
  );
}
