"use client";

import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronRight, Loader2, Wrench, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Phase, Step } from "@/lib/use-chat";
import { cn } from "@/lib/utils";
import { TextShimmer, ease } from "../ui/primitives";

/**
 * Agent "chain of thought": shows each tool call live, then folds into a
 * one-line summary once the answer starts streaming (click to re-open).
 */
export function ToolSteps({
  steps,
  phase,
  status,
  mono,
}: {
  steps: Step[];
  phase: Phase;
  /** replaces "Thinking…" */
  status?: string;
  /** set the working line in monospace */
  mono?: boolean;
}) {
  const working = phase === "thinking" || phase === "tools";
  const [open, setOpen] = useState(working);
  const wasWorking = useRef(working);

  useEffect(() => {
    if (wasWorking.current && !working) {
      const t = setTimeout(() => setOpen(false), 350);
      wasWorking.current = working;
      return () => clearTimeout(t);
    }
    wasWorking.current = working;
  }, [working]);

  if (!working && steps.length === 0) return null;

  const totalMs = steps.reduce((a, s) => a + (s.ms ?? 0), 0);
  const current = [...steps].reverse().find((s) => s.status === "running");

  return (
    <div className="text-sm">
      <button
        type="button"
        disabled={working}
        onClick={() => setOpen((o) => !o)}
        className="group flex h-7 items-center gap-1.5 text-muted-foreground transition-colors enabled:hover:text-foreground disabled:cursor-default"
      >
        <AnimatePresence mode="wait" initial={false}>
          {working ? (
            <motion.span
              key={current ? current.id : `${phase}:${status ?? ""}`}
              initial={{ opacity: 0, y: 4, filter: "blur(4px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: -4, filter: "blur(4px)" }}
              transition={{ duration: 0.25 }}
            >
              <TextShimmer className={cn(mono && "font-mono text-[13px]")}>
                {phase === "thinking" ? (status ?? "Thinking…") : current ? `${current.label}…` : "Working…"}
              </TextShimmer>
            </motion.span>
          ) : (
            <motion.span
              key="summary"
              initial={{ opacity: 0, y: 4, filter: "blur(4px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              transition={{ duration: 0.25 }}
              className="flex items-center gap-1.5"
            >
              <Wrench className="size-3.5" />
              Used {steps.length} {steps.length === 1 ? "tool" : "tools"}
              {totalMs > 0 && <span className="text-subtle">· {(totalMs / 1000).toFixed(1)}s</span>}
              <ChevronRight className={cn("size-3.5 transition-transform duration-200", open && "rotate-90")} />
            </motion.span>
          )}
        </AnimatePresence>
      </button>

      <AnimatePresence initial={false}>
        {open && steps.length > 0 && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease }}
            className="overflow-hidden"
          >
            <ol className="relative mt-1.5 ml-[7px] space-y-0.5 border-l border-border pb-1 pl-5">
              {steps.map((s) => (
                <StepRow key={s.id} step={s} />
              ))}
            </ol>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Keeps a long value (an image's data URL) from filling the step's details. */
// Big results (an image, a protein's coordinates) are cut down to a preview here.
const shorten = (_: string, v: unknown) =>
  typeof v === "string" && v.length > 200
    ? `${v.slice(0, 48)}… (${Math.max(1, Math.round(v.length / 1024))} KB)`
    : Array.isArray(v) && v.length > 24
      ? `[${v.length} items]`
      : v;

function StepRow({ step }: { step: Step }) {
  const [expanded, setExpanded] = useState(false);
  const running = step.status === "running";

  return (
    <motion.li
      initial={{ opacity: 0, x: -6, filter: "blur(4px)" }}
      animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
      transition={{ duration: 0.35, ease }}
      className="relative"
    >
      <span className="absolute top-[7px] -left-[29px] grid size-[17px] place-items-center rounded-full bg-background ring-1 ring-border">
        <AnimatePresence mode="wait" initial={false}>
          {running ? (
            <motion.span key="spin" exit={{ scale: 0.4, opacity: 0 }}>
              <Loader2 className="size-2.5 animate-spin text-muted-foreground" />
            </motion.span>
          ) : step.status === "cancelled" ? (
            <motion.span key="x" initial={{ scale: 0.4 }} animate={{ scale: 1 }}>
              <X className="size-2.5 text-subtle" />
            </motion.span>
          ) : (
            <motion.span
              key="check"
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: "spring", bounce: 0.5, duration: 0.4 }}
            >
              <Check className="size-2.5 text-foreground" strokeWidth={3} />
            </motion.span>
          )}
        </AnimatePresence>
      </span>

      <button
        type="button"
        onClick={() => !running && setExpanded((e) => !e)}
        className="flex w-full items-center gap-2 rounded-md py-1 text-left"
      >
        {running ? (
          <TextShimmer>{step.label}…</TextShimmer>
        ) : (
          <span className={cn("text-foreground/80", step.status === "cancelled" && "text-subtle line-through")}>
            {step.doneLabel}
          </span>
        )}
        {!running && step.status === "done" && <span className="text-xs text-subtle">{step.meta}</span>}
        <code className="ml-auto hidden rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground sm:inline">
          {step.name}
        </code>
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease }}
            className="overflow-hidden"
          >
            <pre className="scroll-thin my-1.5 max-h-56 overflow-auto rounded-lg border border-border bg-muted/50 p-3 font-mono text-[11.5px] leading-5 text-muted-foreground">
              <span className="text-foreground">{step.name}</span>({JSON.stringify(step.args)})
              {"\n"}
              <span className="text-subtle">→ </span>
              {JSON.stringify(step.result, shorten, 2)}
            </pre>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.li>
  );
}
