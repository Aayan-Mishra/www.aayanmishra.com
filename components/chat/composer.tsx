"use client";

import { AnimatePresence, motion } from "motion/react";
import { ArrowUp, CircleAlert, ImagePlus, Square, Upload, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { LIMITS } from "@/lib/chat-protocol";
import { SAMPLE_PHOTOS } from "@/lib/image-input";
import { cn } from "@/lib/utils";
import { ease } from "../ui/primitives";
import { SizePicker } from "./size-picker";

const placeholders = [
  "Ask anything about Aayan…",
  "What is Athena?",
  "Where does he work?",
  "What's his tech stack?",
  "Has he published research?",
  "Send a photo of a fighter jet…",
];

const PHOTO_NOTE = "Stallion looks for fighter jets in it. This site doesn't keep your photo.";

/** The photo button's menu: upload one, or try a sample. */
function PhotoMenu({ onUpload, onSample, onClose }: { onUpload: () => void; onSample: (src: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!ref.current?.parentElement?.contains(e.target as Node)) onClose();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [onClose]);
  const item = "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm text-foreground transition-colors hover:bg-muted";
  return (
    <motion.div
      ref={ref}
      role="menu"
      initial={{ opacity: 0, y: 6, scale: 0.97, filter: "blur(4px)" }}
      animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
      exit={{ opacity: 0, y: 4, scale: 0.98, filter: "blur(4px)" }}
      transition={{ duration: 0.2, ease }}
      style={{ transformOrigin: "0% 100%" }}
      className="absolute bottom-full left-0 z-20 mb-2 w-72 rounded-2xl border border-border bg-surface p-1.5 shadow-[0_16px_40px_-16px_rgba(0,0,0,0.3)]"
    >
      <button type="button" role="menuitem" onClick={onUpload} className={item}>
        <Upload className="size-4 text-subtle" />
        Upload a photo
      </button>
      <p className="px-2.5 pt-2 pb-1 text-[11px] font-medium text-subtle">Or try a sample</p>
      {SAMPLE_PHOTOS.map((p) => (
        <button key={p.src} type="button" role="menuitem" onClick={() => onSample(p.src)} className={item}>
          <img src={p.src} alt="" className="h-7 w-10 rounded-md object-cover ring-1 ring-border" />
          {p.label}
        </button>
      ))}
      <p className="mt-1 border-t border-border px-2.5 pt-2 pb-1 text-[11px] leading-4 text-subtle">{PHOTO_NOTE}</p>
    </motion.div>
  );
}

function RotatingPlaceholder() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => (x + 1) % placeholders.length), 3200);
    return () => clearInterval(t);
  }, []);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-4 top-3.5 overflow-hidden text-[15px] leading-6 text-subtle">
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={i}
          initial={{ y: 10, opacity: 0, filter: "blur(4px)" }}
          animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
          exit={{ y: -10, opacity: 0, filter: "blur(4px)" }}
          transition={{ duration: 0.35 }}
          className="block truncate"
        >
          {placeholders[i]}
        </motion.span>
      </AnimatePresence>
    </div>
  );
}

export function Composer({
  value,
  onChange,
  onSubmit,
  onStop,
  busy,
  photo,
  photoError,
  onPhoto,
  onSample,
  onClearPhoto,
  autoFocus,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  busy: boolean;
  /** a photo waiting to be sent, as a data URL */
  photo?: string | null;
  photoError?: string | null;
  onPhoto: (file: Blob) => void;
  onSample: (src: string) => void;
  onClearPhoto: () => void;
  autoFocus?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // the photo menu or the picture size ruler, whichever is open
  const [menu, setMenu] = useState<"photo" | "size" | null>(null);
  const sizeOpen = useCallback((open: boolean) => setMenu(open ? "size" : null), []);
  const closeMenu = useCallback(() => setMenu(null), []);
  const [dragging, setDragging] = useState(false);
  const canSend = (value.trim().length > 0 || !!photo) && !busy;
  const imageIn = (files: FileList | null | undefined) => [...(files ?? [])].find((f) => f.type.startsWith("image/"));

  // auto-grow
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = Math.min(el.scrollHeight, 200) + "px";
  }, [value]);

  // "/" focuses the input from anywhere
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "/" && !["INPUT", "TEXTAREA"].includes(t.tagName) && !t.isContentEditable) {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (autoFocus && window.matchMedia("(pointer: fine)").matches) ref.current?.focus();
  }, [autoFocus]);

  return (
    <motion.div
      layoutId="composer"
      transition={{ type: "spring", bounce: 0.12, duration: 0.6 }}
      style={{ borderRadius: 22 }}
      onDragOver={(e) => {
        if (![...e.dataTransfer.types].includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={(e) => {
        const file = imageIn(e.dataTransfer.files);
        setDragging(false);
        if (!file) return;
        e.preventDefault();
        onPhoto(file);
      }}
      className={cn(
        "relative w-full border border-border bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-16px_rgba(0,0,0,0.18)] transition-[border-color,box-shadow] duration-200 focus-within:border-border-strong focus-within:shadow-[0_1px_2px_rgba(0,0,0,0.05),0_16px_40px_-16px_rgba(0,0,0,0.25)] dark:shadow-none",
        dragging && "border-foreground/40 border-dashed",
        className,
      )}
    >
      <AnimatePresence initial={false}>
        {(photo || photoError) && (
          <motion.div
            key="photo"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease }}
            className="overflow-hidden"
          >
            <div className="flex items-center gap-3 px-3 pt-3">
              {photo ? (
                <>
                  <div className="relative shrink-0">
                    <img src={photo} alt="Photo to send" className="size-14 rounded-xl object-cover ring-1 ring-border" />
                    <button
                      type="button"
                      onClick={onClearPhoto}
                      aria-label="Remove photo"
                      className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-foreground text-background ring-2 ring-surface transition-transform hover:scale-110"
                    >
                      <X className="size-3" strokeWidth={3} />
                    </button>
                  </div>
                  <p className="text-xs leading-5 text-subtle">{PHOTO_NOTE}</p>
                </>
              ) : (
                <p role="alert" className="flex items-center gap-2 text-xs leading-5 text-muted-foreground">
                  <CircleAlert className="size-3.5 shrink-0 text-subtle" />
                  {photoError}
                </p>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="relative">
        <textarea
          ref={ref}
          rows={1}
          maxLength={LIMITS.messageChars}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onPaste={(e) => {
            const file = imageIn(e.clipboardData.files);
            if (!file) return;
            e.preventDefault();
            onPhoto(file);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (canSend) onSubmit();
            }
          }}
          aria-label="Ask a question about Aayan"
          className="scroll-thin block max-h-[200px] w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-[15px] leading-6 outline-none"
        />
        {!value &&
          (photo ? (
            <div aria-hidden className="pointer-events-none absolute inset-x-4 top-3.5 truncate text-[15px] leading-6 text-subtle">
              Ask about this photo, or just send it
            </div>
          ) : (
            <RotatingPlaceholder />
          ))}
      </div>

      <div className="relative flex items-center justify-between gap-2 px-2.5 pt-1 pb-2.5">
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const file = imageIn(e.target.files);
            e.target.value = ""; // so picking the same photo again still counts
            if (file) onPhoto(file);
          }}
        />
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => setMenu((m) => (m === "photo" ? null : "photo"))}
            aria-label="Add a photo for Stallion"
            aria-haspopup="menu"
            aria-expanded={menu === "photo"}
            title="Add a photo for Stallion"
            className={cn(
              "grid size-8 shrink-0 place-items-center rounded-full text-subtle transition-colors hover:bg-muted hover:text-foreground",
              menu === "photo" && "bg-muted text-foreground",
            )}
          >
            <ImagePlus className="size-[18px]" />
          </button>
          <SizePicker open={menu === "size"} onOpenChange={sizeOpen} />
        </div>
        <AnimatePresence>
          {menu === "photo" && (
            <PhotoMenu
              onClose={closeMenu}
              onUpload={() => {
                setMenu(null);
                fileRef.current?.click();
              }}
              onSample={(src) => {
                setMenu(null);
                onSample(src);
                ref.current?.focus();
              }}
            />
          )}
        </AnimatePresence>

        <motion.button
          type="button"
          onClick={busy ? onStop : onSubmit}
          disabled={!busy && !canSend}
          aria-label={busy ? "Stop generating" : "Send message"}
          whileTap={{ scale: 0.9 }}
          className={cn(
            "relative grid size-8 shrink-0 place-items-center overflow-hidden rounded-full transition-colors duration-200",
            busy || canSend ? "bg-accent text-accent-foreground" : "bg-muted text-subtle",
          )}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={busy ? "stop" : "send"}
              initial={{ scale: 0.3, opacity: 0, rotate: busy ? -90 : 90 }}
              animate={{ scale: 1, opacity: 1, rotate: 0 }}
              exit={{ scale: 0.3, opacity: 0 }}
              transition={{ type: "spring", bounce: 0.35, duration: 0.4 }}
              className="grid place-items-center"
            >
              {busy ? <Square className="size-3 fill-current" /> : <ArrowUp className="size-4" strokeWidth={2.5} />}
            </motion.span>
          </AnimatePresence>
        </motion.button>
      </div>
    </motion.div>
  );
}
