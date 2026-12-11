"use client";

import { AnimatePresence, motion } from "motion/react";
import { ArrowUp, Square } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { LIMITS } from "@/lib/chat-protocol";
import { cn } from "@/lib/utils";

const placeholders = [
  "Ask anything about Aayan…",
  "What is Athena?",
  "Where does he work?",
  "What's his tech stack?",
  "Has he published research?",
];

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
  autoFocus,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  busy: boolean;
  autoFocus?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const canSend = value.trim().length > 0 && !busy;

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
      className={cn(
        "relative w-full border border-border bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-16px_rgba(0,0,0,0.18)] transition-[border-color,box-shadow] duration-200 focus-within:border-border-strong focus-within:shadow-[0_1px_2px_rgba(0,0,0,0.05),0_16px_40px_-16px_rgba(0,0,0,0.25)] dark:shadow-none",
        className,
      )}
    >
      <div className="relative">
        <textarea
          ref={ref}
          rows={1}
          maxLength={LIMITS.messageChars}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (canSend) onSubmit();
            }
          }}
          aria-label="Ask a question about Aayan"
          className="scroll-thin block max-h-[200px] w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-[15px] leading-6 outline-none"
        />
        {!value && <RotatingPlaceholder />}
      </div>

      <div className="flex items-center justify-end gap-2 px-2.5 pt-1 pb-2.5">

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
