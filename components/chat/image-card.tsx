"use client";

import { AnimatePresence, animate, motion, useReducedMotion } from "motion/react";
import { ArrowUpRight, Download, Maximize2 } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Aspect, ImageStep } from "@/lib/server/odyssey";
import type { Step } from "@/lib/use-chat";
import { ImageViewer } from "../ui/image-viewer";
import { ease } from "../ui/primitives";
import { paintNoise } from "../ui/term-art";
import { useProjectOpener } from "../project-modal";
import { getJob, make, subscribeJobs, type Job } from "./image-store";
import { SleepingCard, SleepingComputer } from "./sleeping-computer";

const RATIOS: Record<Aspect, number> = { square: 1, portrait: 832 / 1216, landscape: 1216 / 832 };

type Ready = Extract<ImageStep, { ticket: string }>;

function ready(result: unknown): Ready | null {
  const r = result as Partial<Ready> | null;
  return r && typeof r.ticket === "string" && r.request ? (r as Ready) : null;
}

/** "OdysseyXL 2.0" when a version was asked for */
const xlName = (model?: string) => {
  const v = model?.match(/\d+(?:\.\d+)?/)?.[0];
  return v ? `OdysseyXL ${v.includes(".") ? v : `${v}.0`}` : "OdysseyXL";
};

const clock = (s: number) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);

const noJob = () => undefined;

/**
 * The picture Bloom's generate_image step asked for, made by OdysseyXL: a frame of the coloured noise a
 * diffusion model starts from, until the picture sharpens out of it. The making itself happens in
 * components/chat/image-store.ts.
 */
export function ImageCard({ step }: { step: Step }) {
  const still = useReducedMotion();
  const job = useSyncExternalStore(subscribeJobs, () => getJob(step.id), noJob);
  const r = step.status === "done" ? ready(step.result) : null;

  // start straight away, once
  useEffect(() => {
    if (r && !getJob(step.id)) void make(step.id, r.request, r.ticket);
  }, [r, step.id]);

  // out of GPU time before anything could start: the computer's already asleep
  const resting = step.status === "done" && !r ? (step.result as { resting?: unknown } | null)?.resting : undefined;
  if (typeof resting === "string") return <SleepingCard back={resting} />;
  if (!r) return null; // still getting ready, or it couldn't start (Bloom says why)

  // ran out while it was being asked for: the card goes to sleep
  const asleep = job?.phase === "error" ? job.resting : undefined;
  const made = job?.phase === "done" ? job.made : null;
  const ratio = made?.width && made.height ? made.width / made.height : RATIOS[r.request.aspect ?? "square"];

  return (
    <motion.figure
      initial={{ opacity: 0, y: 8, filter: "blur(6px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      transition={{ duration: 0.45, ease }}
      className="w-full overflow-hidden rounded-2xl border border-border bg-surface"
      style={{ maxWidth: asleep ? 400 : ratio < 1 ? 320 : ratio > 1 ? 480 : 400 }}
    >
      <AnimatePresence mode="wait" initial={false}>
        {asleep ? (
          <motion.div
            key="asleep"
            initial={still ? false : { opacity: 0, filter: "blur(6px)" }}
            animate={{ opacity: 1, filter: "blur(0px)" }}
            transition={{ duration: 0.4, ease }}
            aria-label="Out of GPU time for today"
          >
            <SleepingComputer back={asleep} />
          </motion.div>
        ) : (
          <Frame key="frame" id={step.id} r={r} job={job} ratio={ratio} still={!!still} />
        )}
      </AnimatePresence>
    </motion.figure>
  );
}

function Frame({ id, r, job, ratio, still }: { id: string; r: Ready; job: Job | undefined; ratio: number; still: boolean }) {
  const openProject = useProjectOpener();
  const noise = useRef<HTMLCanvasElement>(null);
  const [now, setNow] = useState(() => Date.now());
  const [viewing, setViewing] = useState(false);
  const made = job?.phase === "done" ? job.made : null;
  const making = job?.phase === "making" ? job : null;
  const failed = job?.phase === "error" ? job : null;
  const working = !made && !failed;

  // new noise 12 times a second while it's being made, and the seconds since it started
  useEffect(() => {
    const canvas = noise.current;
    if (canvas) paintNoise(canvas);
    if (!working) return;
    const timer = setInterval(() => {
      if (canvas && !still) paintNoise(canvas);
      setNow(Date.now());
    }, 1000 / 12);
    return () => clearInterval(timer);
  }, [working, still]);

  // the noise clears as the picture arrives
  useEffect(() => {
    if (!made || !noise.current) return;
    const fade = animate(noise.current, { opacity: 0 }, { duration: still ? 0 : 1.2, ease: "easeOut" });
    return () => fade.stop();
  }, [made, still]);

  const elapsed = making ? Math.max(0, Math.floor((now - making.started) / 1000)) : 0;
  const filename = made ? `odysseyxl-${made.seed || "image"}.webp` : "";

  return (
    <motion.div initial={still ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3, ease }}>
      <div
        onClick={made ? () => setViewing(true) : undefined}
        className={`group/img relative overflow-hidden bg-[#2a2420] ${made ? "cursor-zoom-in" : ""}`}
        style={{ aspectRatio: ratio }}
      >
        {made && (
          // eslint-disable-next-line @next/next/no-img-element
          <motion.img
            src={made.src}
            alt={made.prompt}
            initial={still ? false : { filter: "blur(14px) saturate(0.4)", scale: 1.06 }}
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
          className={`pointer-events-none absolute inset-0 size-full transition-opacity ${failed ? "opacity-40" : ""}`}
        />
        {made && (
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
        {making && (
          <span
            role="status"
            className="absolute bottom-2 left-2 rounded-md bg-black/55 px-1.5 py-0.5 font-mono text-[10px] text-white/90 tabular-nums backdrop-blur-sm"
          >
            {xlName(r.request.model)} · {clock(elapsed)}
          </span>
        )}
      </div>

      {(made || failed) && (
        <motion.figcaption
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.4, delay: still || !made ? 0 : 0.6 }}
          className="space-y-1.5 border-t border-border px-3.5 py-2.5 text-xs text-muted-foreground"
        >
          {failed && (
            <p role="alert" className="leading-5">
              {failed.error}
              {failed.retry && (
                <>
                  {" "}
                  <button
                    type="button"
                    onClick={() => void make(id, r.request, r.ticket)}
                    className="font-medium text-foreground underline-offset-2 hover:underline"
                  >
                    Try again
                  </button>
                </>
              )}
            </p>
          )}
          {made && (
            <>
              <p title={made.prompt} className="line-clamp-2 leading-5 whitespace-pre-line text-foreground/80">
                {made.prompt}
              </p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-medium text-foreground">{made.model}</span>
                {made.seed > 0 && (
                  <>
                    <span className="text-subtle">·</span>
                    <span className="tabular-nums">seed {made.seed}</span>
                  </>
                )}
                {made.seconds > 0 && (
                  <>
                    <span className="text-subtle">·</span>
                    <span className="tabular-nums">{made.seconds < 60 ? `${made.seconds.toFixed(1)}s` : clock(Math.round(made.seconds))}</span>
                  </>
                )}
                <span className="ml-auto flex items-center gap-3">
                  <a href={made.src} download={filename} className="inline-flex items-center gap-1 transition-colors hover:text-foreground">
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
            </>
          )}
        </motion.figcaption>
      )}

      {made && (
        <ImageViewer
          open={viewing}
          onClose={() => setViewing(false)}
          src={made.src}
          alt={made.prompt}
          download={{ href: made.src, filename }}
          caption={
            <>
              <span className="text-white/90">{made.prompt}</span>
              <br />
              {made.model}
              {made.seed > 0 ? ` · seed ${made.seed}` : ""}
            </>
          }
        />
      )}
    </motion.div>
  );
}
