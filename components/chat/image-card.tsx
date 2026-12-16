"use client";

import { AnimatePresence, animate, motion, useReducedMotion } from "motion/react";
import { ArrowUpRight, CheckIcon, Download, Maximize2, XIcon } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Aspect, Check, ImageRequest, ImageStep, Mode } from "@/lib/server/odyssey";
import type { Step } from "@/lib/use-chat";
import { ImageViewer } from "../ui/image-viewer";
import { ease } from "../ui/primitives";
import { paintNoise } from "../ui/term-art";
import { useProjectOpener } from "../project-modal";
import { clearJob, getJob, make, subscribeJobs, upscale, type Job } from "./image-store";
import { useMegapixels } from "./picture-size";
import { SleepingCard, SleepingComputer } from "./sleeping-computer";

const RATIOS: Record<Aspect, number> = { square: 1, portrait: 832 / 1216, landscape: 1216 / 832 };
const VIDEO_RATIOS: Record<Aspect, number> = { square: 1, portrait: 480 / 864, landscape: 864 / 480 };

type Ready = Extract<ImageStep, { ticket: string }>;

function ready(result: unknown): Ready | null {
  const r = result as Partial<Ready> | null;
  return r && typeof r.ticket === "string" && r.request && Array.isArray(r.modes) && r.modes.length ? (r as Ready) : null;
}

const MODES: Record<Mode, { name: string; what: (r: ImageRequest, mp: number) => string; how: string; alpha?: boolean }> = {
  quality: {
    name: "Odyssey Pro (quality)",
    what: () => "2K video with sound · about 15 minutes",
    how: "The same video, redrawn at 2560×1440",
    alpha: true,
  },
  odysseyxl: {
    name: "OdysseyXL",
    what: () => "Photoreal image · a few seconds",
    how: "Aayan's SDXL fine-tune",
  },
  pro: {
    name: "Odyssey Pro",
    what: (r, mp) =>
      r.kind === "video"
        ? "Video with sound · about three minutes"
        : r.kind === "either"
          ? "Image or video · a few minutes"
          : `${mp} MP image · ${mp > 4 ? "a minute or two" : "about a minute"}`,
    how: "Agentic multimodal generation",
    alpha: true,
  },
};

const ORDER: Mode[] = ["odysseyxl", "pro", "quality"];

/** "OdysseyXL 2.0" when a version was asked for */
const xlName = (model?: string) => {
  const v = model?.match(/\d+(?:\.\d+)?/)?.[0];
  return v ? `OdysseyXL ${v.includes(".") ? v : `${v}.0`}` : "OdysseyXL";
};

/** A video prompt is written in fields for the video model (the scene by shot, its sound, its music):
 *  shown as the scene, with its sound after it. */
function readable(prompt: string) {
  const field = (name: string) => new RegExp(`${name}:\\s*([\\s\\S]*?)(?=\\n\\s*[a-z_]+:|$)`).exec(prompt)?.[1]?.trim();
  const scene = field("integrated_multimodal_description");
  if (!scene) return prompt;
  const sound = field("overall_soundscape");
  return [scene.replace(/\[Shot \d+\]\s*/g, "").replace(/<Picture 1>/g, "the opening frame"), sound && sound !== "N/A" ? `Sound: ${sound}` : ""]
    .filter(Boolean)
    .join("\n");
}

const clock = (s: number) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);

const noJob = () => undefined;

/**
 * What Bloom's generate_image step asked for. If both modes are connected and the visitor didn't
 * name one, the card first asks which to use; once they pick, the choice gives way to the frame,
 * which fills with the coloured noise a diffusion model starts from until the picture (or video)
 * sharpens out of it. The making itself happens in components/chat/image-store.ts.
 */
/** Megapixels, rounded: 5024x3360 is 17 by area, but it's MiniMax's 16 MP size, so it says 16. */
const megapixels = (w: number, h: number) => Math.max(1, Math.round((w * h) / (1024 * 1024)));

export function ImageCard({ step }: { step: Step }) {
  const still = useReducedMotion();
  const job = useSyncExternalStore(subscribeJobs, () => getJob(step.id), noJob);
  const r = step.status === "done" ? ready(step.result) : null;

  // nothing to choose (one mode, or the visitor named it): start straight away, once
  useEffect(() => {
    if (r?.mode && !getJob(step.id)) void make(step.id, r.mode, r.request, r.ticket);
  }, [r, step.id]);

  // out of GPU time before anything could start: the computer's already asleep
  const resting = step.status === "done" && !r ? (step.result as { resting?: unknown } | null)?.resting : undefined;
  if (typeof resting === "string") return <SleepingCard back={resting} />;
  if (!r) return null; // still getting ready, or it couldn't start (Bloom says why)

  // ran out while it was being asked for: the card goes to sleep
  const asleep = job?.phase === "error" ? job.resting : undefined;
  const choosing = !job && !r.mode;
  const made = job?.phase === "done" ? job.made : null;
  const making = job?.phase === "making" ? job : null;
  const kind = made?.kind ?? making?.kind ?? (r.request.kind === "video" ? "video" : "image");
  const aspect: Aspect = making?.aspect ?? r.request.aspect ?? (making && making.mode !== "odysseyxl" ? "landscape" : "square");
  const ratio = made?.width && made.height ? made.width / made.height : (kind === "video" ? VIDEO_RATIOS : RATIOS)[aspect];

  return (
    <motion.figure
      initial={{ opacity: 0, y: 8, filter: "blur(6px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      transition={{ duration: 0.45, ease }}
      className="w-full overflow-hidden rounded-2xl border border-border bg-surface"
      style={{ maxWidth: asleep ? 400 : choosing ? 480 : ratio < 1 ? 320 : ratio > 1 ? 480 : 400 }}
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
        ) : choosing ? (
          <Picker key="picker" r={r} still={!!still} onPick={(mode) => void make(step.id, mode, r.request, r.ticket)} />
        ) : (
          <Frame key="frame" id={step.id} r={r} job={job} ratio={ratio} still={!!still} />
        )}
      </AnimatePresence>
    </motion.figure>
  );
}

function Picker({ r, still, onPick }: { r: Ready; still: boolean; onPick: (mode: Mode) => void }) {
  const mp = useMegapixels();
  return (
    <motion.div
      initial={still ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={still ? { opacity: 0 } : { opacity: 0, scale: 0.97, filter: "blur(6px)" }}
      transition={{ duration: 0.25, ease }}
      className="p-3.5"
    >
      <p className="text-sm font-medium text-foreground">How should it be made?</p>
      <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-muted-foreground" title={r.request.prompt}>
        {r.request.prompt}
      </p>
      <div role="group" aria-label="Choose a mode" className="mt-3 grid gap-2 sm:grid-cols-2">
        {[...r.modes].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => onPick(m)}
            className="rounded-xl border border-border px-3 py-2.5 text-left transition-colors hover:border-foreground/25 hover:bg-foreground/[0.03] focus-visible:border-foreground/40 focus-visible:outline-none"
          >
            <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">
              {m === "odysseyxl" ? xlName(r.request.model) : m === "pro" && r.modes.includes("quality") ? "Odyssey Pro (fast)" : MODES[m].name}
              {MODES[m].alpha && (
                <span className="rounded-full border border-border px-1.5 text-[10px] leading-4 font-normal text-muted-foreground">Alpha</span>
              )}
            </span>
            <span className="mt-0.5 block text-xs text-muted-foreground">{MODES[m].what(r.request, mp)}</span>
            <span className="mt-1.5 block text-[11px] text-subtle">{MODES[m].how}</span>
          </button>
        ))}
      </div>
    </motion.div>
  );
}

function progress(job: Extract<Job, { phase: "making" }>, r: Ready) {
  if (job.mode === "odysseyxl") return xlName(r.request.model);
  if (job.status === "checking") return "Odyssey Pro is checking its work";
  if (job.status === "fixing") return "Odyssey Pro is fixing its work";
  return "Odyssey Pro is at work";
}

type Line = { item: string; state: "checking" | "fixing" | "ok" | "failed"; fixed?: boolean; note?: string };

/** What Odyssey Pro checks in what it made: the list while it's checking and fixing, then the results. */
function CheckList({ title, lines }: { title: string; lines: Line[] }) {
  return (
    <div>
      <p className="font-medium text-foreground/80">{title}</p>
      <ul className="mt-1 space-y-0.5">
        {lines.map((l) => (
          <li key={l.item} title={l.note || undefined} className="flex items-start gap-1.5 leading-5">
            {l.state === "ok" ? (
              <CheckIcon aria-label="Passed" className="mt-1 size-3 shrink-0 text-foreground/70" />
            ) : l.state === "checking" ? (
              <span aria-hidden className="mx-[3px] mt-[7px] size-1.5 shrink-0 rounded-full bg-subtle" />
            ) : (
              <XIcon aria-label={l.state === "fixing" ? "Being fixed" : "Didn't pass"} className="mt-1 size-3 shrink-0 text-subtle" />
            )}
            <span className={l.state === "failed" ? "text-subtle" : ""}>{l.item}</span>
            {(l.fixed || l.state === "fixing") && (
              <span className="mt-0.5 shrink-0 rounded-full border border-border px-1.5 text-[10px] leading-4">
                {l.fixed ? "Fixed" : "Fixing"}
              </span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The list while it's being made: every check pending while checking, the failed ones marked while fixing. */
function liveLines(checks: string[], status: string | undefined, fixing: string[] = []): Line[] {
  return checks.map((item) => ({ item, state: status === "fixing" ? (fixing.includes(item) ? "fixing" : "ok") : "checking" }));
}

const resultLines = (checks: Check[]): Line[] =>
  checks.map((c) => ({ item: c.item, state: c.ok ? "ok" : "failed", fixed: c.fixed, note: c.note }));

function Frame({ id, r, job, ratio, still }: { id: string; r: Ready; job: Job | undefined; ratio: number; still: boolean }) {
  const openProject = useProjectOpener();
  const noise = useRef<HTMLCanvasElement>(null);
  const [now, setNow] = useState(() => Date.now());
  const [viewing, setViewing] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const made = job?.phase === "done" ? job.made : null;
  const making = job?.phase === "making" ? job : null;
  const failed = job?.phase === "error" ? job : null;
  const working = !made && !failed;
  // Odyssey Pro (quality): its video is showing while the 2K version is made
  const up = job?.phase === "done" ? job.upscale : undefined;
  const upscaling = up && "started" in up ? up : null;

  // new noise 12 times a second while it's being made, and the seconds since it (or its 2K pass) started
  useEffect(() => {
    const canvas = noise.current;
    if (canvas) paintNoise(canvas);
    if (!working && !upscaling) return;
    const id = setInterval(
      () => {
        if (working && canvas && !still) paintNoise(canvas);
        setNow(Date.now());
      },
      working ? 1000 / 12 : 1000,
    );
    return () => clearInterval(id);
  }, [working, upscaling, still]);

  // the noise clears as the picture arrives
  useEffect(() => {
    if (!made || !noise.current) return;
    const fade = animate(noise.current, { opacity: 0 }, { duration: still ? 0 : 1.2, ease: "easeOut" });
    return () => fade.stop();
  }, [made, still]);

  const elapsed = making ? Math.max(0, Math.floor((now - making.started) / 1000)) : 0;
  const raw = made?.prompt ?? making?.prompt;
  const prompt = raw && readable(raw);
  const pro = (made?.mode ?? making?.mode ?? failed?.mode ?? "odysseyxl") !== "odysseyxl";
  const name = made ? (made.mode !== "odysseyxl" ? "Odyssey Pro" : made.model) : "";
  const ext = made?.kind === "video" ? "mp4" : "webp";
  const filename = made ? `${made.mode !== "odysseyxl" ? "odyssey-pro" : "odysseyxl"}-${made.seed || made.kind}.${ext}` : "";
  const upElapsed = upscaling ? Math.max(0, Math.floor((now - upscaling.started) / 1000)) : 0;

  return (
    <motion.div initial={still ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3, ease }}>
      <div
        onClick={made?.kind === "image" ? () => setViewing(true) : undefined}
        className={`group/img relative overflow-hidden bg-[#2a2420] ${made?.kind === "image" ? "cursor-zoom-in" : ""}`}
        style={{ aspectRatio: ratio }}
      >
        {made?.kind === "image" && (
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
        {made?.kind === "video" && (
          <motion.video
            key={made.src}
            src={made.src}
            aria-label={made.prompt}
            autoPlay
            muted
            loop
            playsInline
            controls
            initial={still ? false : { opacity: 0, filter: "blur(10px)" }}
            animate={{ opacity: 1, filter: "blur(0px)" }}
            transition={{ duration: 1.2, ease }}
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
        {made?.kind === "image" && (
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
            {progress(making, r)} · {clock(elapsed)}
          </span>
        )}
        {upscaling && (
          <span
            role="status"
            className="absolute top-2 left-2 rounded-md bg-black/55 px-1.5 py-0.5 font-mono text-[10px] text-white/90 tabular-nums backdrop-blur-sm"
          >
            {upscaling.status === "upscaling" ? "Upscaling to 2K" : upscaling.status === "waiting" ? "Waiting for the 2K upscaler" : "Sending it to the 2K upscaler"}{" "}
            · {clock(upElapsed)}
          </span>
        )}
      </div>

      {(made || failed || (making && prompt)) && (
        <motion.figcaption
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.4, delay: still || !made ? 0 : 0.6 }}
          className="space-y-1.5 border-t border-border px-3.5 py-2.5 text-xs text-muted-foreground"
        >
          {prompt && (
            <p
              onClick={pro ? () => setPromptOpen((o) => !o) : undefined}
              title={promptOpen ? undefined : prompt}
              className={`leading-5 whitespace-pre-line text-foreground/80 ${pro ? "cursor-pointer" : ""} ${promptOpen ? "" : pro ? "line-clamp-3" : "line-clamp-2"}`}
            >
              {pro && <span className="font-medium text-foreground">Refined prompt: </span>}
              {prompt}
            </p>
          )}
          {making?.checks?.length ? (
            <CheckList
              title={making.status === "fixing" ? "Fixing what didn't pass" : "Checking its work"}
              lines={liveLines(making.checks, making.status, making.fixing)}
            />
          ) : null}
          {made?.checks?.length ? (
            <CheckList title={made.kind === "video" ? "Checked its opening frame" : "Checked its work"} lines={resultLines(made.checks)} />
          ) : null}
          {failed && (
            <p role="alert" className="leading-5">
              {failed.error}
              {failed.retry && (
                <>
                  {" "}
                  <button
                    type="button"
                    onClick={() => void make(id, failed.mode, r.request, r.ticket)}
                    className="font-medium text-foreground underline-offset-2 hover:underline"
                  >
                    Try again
                  </button>
                </>
              )}
              {r.modes.length > 1 && !r.mode && (
                <>
                  {" "}
                  <button
                    type="button"
                    onClick={() => clearJob(id)}
                    className="font-medium text-foreground underline-offset-2 hover:underline"
                  >
                    Choose another mode
                  </button>
                </>
              )}
            </p>
          )}
          {up?.status === "error" && made && (
            <p role="alert" className="leading-5">
              Couldn&apos;t make the 2K version. {up.error} This is the {made.width}×{made.height} one.
              {up.retry && (
                <>
                  {" "}
                  <button
                    type="button"
                    onClick={() => void upscale(id, made)}
                    className="font-medium text-foreground underline-offset-2 hover:underline"
                  >
                    Try 2K again
                  </button>
                </>
              )}
            </p>
          )}
          {made && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-medium text-foreground">{name}</span>
              {made.mode !== "odysseyxl" && <span className="rounded-full border border-border px-1.5 text-[10px] leading-4">Alpha</span>}
              {up?.status === "done" && <span className="rounded-full border border-border px-1.5 text-[10px] leading-4 tabular-nums">2K</span>}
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
                {made.full && (
                  <a
                    href={made.full}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open the full-size original"
                    className="group inline-flex items-center gap-0.5 tabular-nums transition-colors hover:text-foreground"
                  >
                    {megapixels(made.width, made.height)} MP
                    <ArrowUpRight className="size-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                  </a>
                )}
                <a href={made.src} download={filename} className="inline-flex items-center gap-1 transition-colors hover:text-foreground">
                  <Download className="size-3.5" />
                  Save
                </a>
                {openProject && made.mode === "odysseyxl" && (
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
          )}
        </motion.figcaption>
      )}

      {made?.kind === "image" && (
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
              {made.mode !== "odysseyxl" ? "Odyssey Pro" : made.model}
              {made.seed > 0 ? ` · seed ${made.seed}` : ""}
              {made.full && (
                <>
                  {" · "}
                  <a href={made.full} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-white">
                    Full size, {megapixels(made.width, made.height)} MP
                  </a>
                </>
              )}
            </>
          }
        />
      )}
    </motion.div>
  );
}
