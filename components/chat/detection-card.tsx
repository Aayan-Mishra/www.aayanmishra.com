"use client";

import { motion, useReducedMotion } from "motion/react";
import { ArrowUpRight } from "lucide-react";
import { useState } from "react";
import type { WidgetSpec } from "@/lib/tool-widgets";
import { cn } from "@/lib/utils";
import { ease } from "../ui/primitives";
import { useProjectOpener } from "../project-modal";

/** Stallion's yellow, as in its video and the machine-learning card. */
const YELLOW = "#FEED00";

/** The photo a visitor sent, with Stallion's boxes drawn over it the way YOLO draws them. */
export function DetectionCard({ spec }: { spec: Extract<WidgetSpec, { type: "detection" }> }) {
  const { image, detections, model, inferenceMs } = spec;
  const [focus, setFocus] = useState<number | null>(null);
  const still = useReducedMotion();
  const openProject = useProjectOpener();
  if (!image) return null;
  const n = detections.length;

  return (
    <figure className="overflow-hidden rounded-2xl border border-border bg-surface">
      <div className="bg-muted/50">
        <div className="relative mx-auto w-fit">
          <img src={image} alt="The photo you sent" className="block max-h-[420px] w-auto max-w-full" />
          {detections.map((d, i) => {
            const [x1, y1, x2, y2] = d.box;
            const labelInside = y1 < 0.07; // no room above the box
            return (
              <motion.div
                key={i}
                initial={still ? false : { opacity: 0, scale: 1.06 }}
                animate={{ opacity: focus === null || focus === i ? 1 : 0.3, scale: 1 }}
                transition={{ duration: 0.35, delay: still || focus !== null ? 0 : 0.2 + i * 0.12, ease }}
                onPointerEnter={() => setFocus(i)}
                onPointerLeave={() => setFocus(null)}
                className="absolute rounded-[3px] border-2"
                style={{
                  left: `${x1 * 100}%`,
                  top: `${y1 * 100}%`,
                  width: `${(x2 - x1) * 100}%`,
                  height: `${(y2 - y1) * 100}%`,
                  borderColor: YELLOW,
                }}
              >
                <span
                  className={cn(
                    "absolute -left-[2px] px-1.5 py-[3px] font-mono text-[10.5px] leading-none font-medium whitespace-nowrap text-black",
                    labelInside ? "top-0 rounded-br-[3px]" : "-top-[2px] -translate-y-full rounded-t-[3px]",
                  )}
                  style={{ background: YELLOW }}
                >
                  {d.label} {d.confidence.toFixed(2)}
                </span>
              </motion.div>
            );
          })}
        </div>
      </div>
      <figcaption className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border px-3.5 py-2.5 text-xs text-muted-foreground">
        <span className="font-medium text-foreground">{model}</span>
        <span className="text-subtle">·</span>
        <span>{n ? `${n} found` : "No fighter jets found"}</span>
        {inferenceMs !== null && (
          <>
            <span className="text-subtle">·</span>
            <span className="tabular-nums">{Math.round(inferenceMs)} ms</span>
          </>
        )}
        <span className="rounded-full border border-border px-2 py-0.5 text-[10.5px] text-subtle">Early model</span>
        {openProject && (
          <button
            type="button"
            onClick={() => openProject("stallion")}
            className="group ml-auto inline-flex items-center gap-0.5 text-muted-foreground transition-colors hover:text-foreground"
          >
            About Stallion
            <ArrowUpRight className="size-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
          </button>
        )}
      </figcaption>
    </figure>
  );
}
