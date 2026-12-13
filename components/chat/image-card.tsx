"use client";

import { animate, motion, useReducedMotion } from "motion/react";
import { ArrowUpRight, Download, Maximize2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Step } from "@/lib/use-chat";
import { ImageViewer } from "../ui/image-viewer";
import { ease } from "../ui/primitives";
import { paintNoise } from "../ui/term-art";
import { useProjectOpener } from "../project-modal";

const RATIOS: Record<string, number> = {
  square: 1,
  portrait: 832 / 1216,
  landscape: 1216 / 832,
};

type Made = {
  image: string;
  model: string;
  prompt: string;
  seed: number;
  width: number;
  height: number;
  seconds: number;
};

function made(result: unknown): Made | null {
  const r = result as Partial<Made> | null;
  return r &&
    typeof r.image === "string" &&
    /^data:image\/(webp|png|jpeg);base64,/.test(r.image)
    ? (r as Made)
    : null;
}

/**
 * An image OdysseyXL is making for the visitor. While it runs, the frame fills with the coloured
 * noise a diffusion model starts from; when it arrives, the noise clears and the picture sharpens
 * out of it, like the diffusion card in the intro.
 */
export function ImageCard({ step }: { step: Step }) {
  const still = useReducedMotion();
  const openProject = useProjectOpener();
  const noise = useRef<HTMLCanvasElement>(null);
  const [elapsed, setElapsed] = useState(0);
  const [viewing, setViewing] = useState(false);
  const result = made(step.result);
  const running = step.status === "running";
  const args = step.args as { aspect?: string; model?: string };
  const ratio =
    result?.width && result.height
      ? result.width / result.height
      : (RATIOS[args.aspect ?? ""] ?? 1);

  // new noise 12 times a second while it works, and a running count of seconds
  useEffect(() => {
    if (!running) return;
    const canvas = noise.current;
    const started = Date.now();
    if (canvas) paintNoise(canvas);
    const id = setInterval(() => {
      if (canvas && !still) paintNoise(canvas);
      setElapsed(Math.floor((Date.now() - started) / 1000));
    }, 1000 / 12);
    return () => clearInterval(id);
  }, [running, still]);

  // the noise clears as the picture arrives
  useEffect(() => {
    if (!result || !noise.current) return;
    const run = animate(
      noise.current,
      { opacity: 0 },
      { duration: still ? 0 : 1.2, ease: "easeOut" },
    );
    return () => run.stop();
  }, [result, still]);

  if (!running && !result) return null; // stopped, or it couldn't be made (Bloom says why)

  return (
    <motion.figure
      initial={{ opacity: 0, y: 8, filter: "blur(6px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      transition={{ duration: 0.45, ease }}
      className="w-full overflow-hidden rounded-2xl border border-border bg-surface"
      style={{ maxWidth: ratio < 1 ? 320 : ratio > 1 ? 480 : 400 }}
    >
      <div
        onClick={result ? () => setViewing(true) : undefined}
        className={`group/img relative overflow-hidden bg-[#2a2420] ${result ? "cursor-zoom-in" : ""}`}
        style={{ aspectRatio: ratio }}
      >
        {result && (
          // eslint-disable-next-line @next/next/no-img-element
          <motion.img
            src={result.image}
            alt={result.prompt}
            initial={
              still
                ? false
                : { filter: "blur(14px) saturate(0.4)", scale: 1.06 }
            }
            animate={{ filter: "blur(0px) saturate(1)", scale: 1 }}
            transition={{ duration: 1.5, ease }}
            className="absolute inset-0 size-full object-cover"
          />
        )}
        <canvas
          ref={noise}
          width={36}
          height={36}
          aria-hidden
          className="absolute inset-0 size-full"
        />
        {result && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setViewing(true);
            }}
            aria-label="View full size"
            title="View full size"
            className="absolute top-2 right-2 grid size-8 place-items-center rounded-full bg-black/45 text-white opacity-0 backdrop-blur transition group-hover/img:opacity-100 hover:bg-black/65 focus-visible:opacity-100 pointer-coarse:opacity-100"
          >
            <Maximize2 className="size-3.5" />
          </button>
        )}
        {running && (
          <span className="absolute bottom-2 left-2 rounded-md bg-black/55 px-1.5 py-0.5 font-mono text-[10px] text-white/90 tabular-nums backdrop-blur-sm">
            {step.label.replace(/^Making an image with /, "")} · {elapsed}s
          </span>
        )}
      </div>
      {result && (
        <motion.figcaption
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.4, delay: still ? 0 : 0.6 }}
          className="space-y-1.5 border-t border-border px-3.5 py-2.5 text-xs text-muted-foreground"
        >
          <p
            className="line-clamp-2 leading-5 text-foreground/80"
            title={result.prompt}
          >
            {result.prompt}
          </p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-medium text-foreground">{result.model}</span>
            {result.seed > 0 && (
              <>
                <span className="text-subtle">·</span>
                <span className="tabular-nums">seed {result.seed}</span>
              </>
            )}
            {result.seconds > 0 && (
              <>
                <span className="text-subtle">·</span>
                <span className="tabular-nums">
                  {result.seconds.toFixed(1)}s
                </span>
              </>
            )}
            <span className="ml-auto flex items-center gap-3">
              <a
                href={result.image}
                download={`odysseyxl-${result.seed || "image"}.webp`}
                className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
              >
                <Download className="size-3.5" />
                Save
              </a>
              {openProject && (
                <button
                  type="button"
                  onClick={() => openProject("odysseyxl")}
                  className="group inline-flex items-center gap-0.5 transition-colors hover:text-foreground"
                >
                  About OdysseyXL
                  <ArrowUpRight className="size-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                </button>
              )}
            </span>
          </div>
        </motion.figcaption>
      )}
      {result && (
        <ImageViewer
          open={viewing}
          onClose={() => setViewing(false)}
          src={result.image}
          alt={result.prompt}
          download={{
            href: result.image,
            filename: `odysseyxl-${result.seed || "image"}.webp`,
          }}
          caption={
            <>
              <span className="text-white/90">{result.prompt}</span>
              <br />
              {result.model}
              {result.seed > 0 && ` · seed ${result.seed}`}
            </>
          }
        />
      )}
    </motion.figure>
  );
}
