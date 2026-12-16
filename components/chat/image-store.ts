// What each image card is making, keyed by its generate_image step's id. It lives outside the card,
// so switching chats or views doesn't lose a picture or start it again, and so Bloom can hold its pen
// while one is being made (components/chat/message.tsx).
//
// OdysseyXL makes an image in one request to /api/odyssey. Odyssey Pro runs as a job on its Space:
// one request starts it, then the card checks on it every few seconds until it's done. Odyssey Pro
// (quality) then shows that video while the OdysseyXL Space redraws it at 2K, and swaps it in.

import type { Aspect, ImageRequest, Made, Mode, ProStatus, UpscaleStatus } from "@/lib/server/odyssey";
import { getMegapixels } from "./picture-size";

type ProStage = "waiting" | "planning" | "drawing" | "checking" | "fixing" | "filming";
const STAGES: ProStage[] = ["waiting", "planning", "drawing", "checking", "fixing", "filming"];

export type Job =
  | {
      phase: "making";
      mode: Mode;
      started: number;
      /** Odyssey Pro's progress, and its plan once Qwen4 has written it */
      status?: ProStage;
      kind?: "image" | "video";
      aspect?: Aspect;
      prompt?: string;
      /** what it's checking in what it made, and the ones it's fixing */
      checks?: string[];
      fixing?: string[];
    }
  | { phase: "done"; made: Made; upscale?: Upscale }
  | { phase: "error"; mode: Mode; error: string; retry: boolean; resting?: string };

/** Odyssey Pro (quality)'s 2K pass, once its video is showing */
export type Upscale =
  | { status: "starting" | "waiting" | "upscaling"; started: number }
  | { status: "done" }
  | { status: "error"; error: string; retry: boolean };

const jobs = new Map<string, Job>();
const listeners = new Set<() => void>();

function set(id: string, job: Job | null) {
  if (job) jobs.set(id, job);
  else jobs.delete(id);
  listeners.forEach((l) => l());
}

export const getJob = (id: string) => jobs.get(id);
export const isMaking = (id: string) => jobs.get(id)?.phase === "making";
export function subscribeJobs(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** Back to choosing a mode, after something went wrong. */
export const clearJob = (id: string) => set(id, null);

/** how often to check on a Pro job: a video takes minutes, so less often */
const CHECK_MS: Record<ProStage, number> = { waiting: 2500, planning: 2500, drawing: 2500, checking: 2500, fixing: 2500, filming: 5000 };
/** the Space keeps a job for 30 minutes; a video should take well under this */
const GIVE_UP_MS = 15 * 60_000;
/** checks in a row that can fail (the Space waking up, say) before giving up on a job */
const MAX_MISSED_CHECKS = 6;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A video arrives as a data URL; browsers play (and save) it more reliably from a blob: URL. */
function playable(made: Made): Made {
  if (made.kind !== "video" || !made.src.startsWith("data:")) return made;
  try {
    const [head, data] = made.src.split(",", 2);
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const type = head.slice(5).split(";")[0] || "video/mp4";
    return { ...made, src: URL.createObjectURL(new Blob([bytes], { type })) };
  } catch {
    return made;
  }
}

async function post(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await fetch("/api/odyssey", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return { error: "Something went wrong on the site. Try again.", retry: true };
  }
}

function fail(id: string, mode: Mode, out: Record<string, unknown>) {
  set(id, {
    phase: "error",
    mode,
    error: typeof out.error === "string" ? out.error : "It couldn't be made just now.",
    retry: out.retry !== false,
    // out of GPU time for today: when it's back, and the card goes to sleep
    ...(typeof out.resting === "string" && { resting: out.resting.slice(0, 40) }),
  });
}

/** how often to check on a 2K upscale, and when to give up on it (it should take well under 20 minutes) */
const UPSCALE_CHECK_MS = 10_000;
const UPSCALE_GIVE_UP_MS = 45 * 60_000;

/** Has the finished video `made` redrawn at 2K, showing it meanwhile. Does nothing if that's under way. */
export async function upscale(id: string, made: Made) {
  const current = jobs.get(id);
  if (!made.upscale || (current?.phase === "done" && current.upscale && current.upscale.status !== "error")) return;
  const started = Date.now();
  const at = (upscale: Upscale, next: Made = made) => set(id, { phase: "done", made: next, upscale });
  const stop = (out: Record<string, unknown>) =>
    at({
      status: "error",
      error: typeof out.error === "string" ? out.error : "It couldn't be upscaled just now.",
      retry: out.retry !== false,
    });
  at({ status: "starting", started });
  try {
    const queued = await post({ action: "upscale", file: made.upscale.file, prompt: made.prompt, ticket: made.upscale.ticket });
    if (typeof queued.job !== "string") return stop(queued);
    let missed = 0;
    while (Date.now() - started < UPSCALE_GIVE_UP_MS) {
      await sleep(UPSCALE_CHECK_MS);
      const out = (await post({ action: "upscale-poll", job: queued.job, ticket: queued.ticket })) as UpscaleStatus | Record<string, unknown>;
      if (out.status === "done") {
        const d = out as Extract<UpscaleStatus, { status: "done" }>;
        // the 2K clip plays through the site (app/api/odyssey/video); the fast one is let go
        if (made.src.startsWith("blob:")) URL.revokeObjectURL(made.src);
        return at({ status: "done" }, { ...made, src: d.src, width: d.width || made.width, height: d.height || made.height });
      }
      if (out.status === "error") return stop(out);
      if (out.status !== "waiting" && out.status !== "upscaling") {
        if (++missed >= MAX_MISSED_CHECKS) return stop({ error: "Lost track of the 2K upscale. Try again in a minute.", retry: true });
        continue;
      }
      missed = 0;
      at({ status: out.status, started });
    }
    stop({ error: "The 2K upscale is taking much longer than usual.", retry: true });
  } catch {
    stop({ error: "Couldn't reach the site for the 2K upscale.", retry: true });
  }
}

/** Makes what step `id` asked for, in `mode`. Does nothing if it's already being made. */
export async function make(id: string, mode: Mode, request: ImageRequest, ticket: string) {
  if (isMaking(id)) return;
  const started = Date.now();
  set(id, { phase: "making", mode, started, ...(mode !== "odysseyxl" && { status: "waiting" as const }) });
  try {
    if (mode === "odysseyxl") {
      const out = await post({ action: "xl", request, ticket });
      if (out.made) set(id, { phase: "done", made: out.made as Made });
      else fail(id, mode, out);
      return;
    }

    // a picture is made at the size picked in the chat box (a video ignores it)
    const queued = await post({
      action: "pro",
      request,
      ticket,
      ...(mode === "quality" ? { quality: true } : { megapixels: getMegapixels() }),
    });
    if (typeof queued.job !== "string") return fail(id, mode, queued);
    let status: ProStage = "waiting";
    let checks: string[] = [];
    let missed = 0;
    while (Date.now() - started < GIVE_UP_MS) {
      await sleep(CHECK_MS[status]);
      const out = (await post({ action: "poll", job: queued.job, ticket: queued.ticket })) as ProStatus | Record<string, unknown>;
      if (out.status === "done") {
        const made = playable((out as { made: Made }).made);
        set(id, { phase: "done", made });
        // quality: the video shows now, and the 2K version replaces it when it's ready
        if (mode === "quality" && made.upscale) void upscale(id, made);
        return;
      }
      if (out.status === "error") return fail(id, mode, out);
      if (!STAGES.includes(out.status as ProStage)) {
        // the check itself failed: the job may well still be running
        if (++missed >= MAX_MISSED_CHECKS) return fail(id, mode, { error: "Lost track of it. Try again in a minute.", retry: true });
        continue;
      }
      missed = 0;
      status = out.status as ProStage;
      const plan = "prompt" in out ? (out as { kind: "image" | "video"; aspect: Aspect; prompt: string }) : null;
      // the list of checks arrives while checking, and stays for the fix that follows
      if ("checks" in out && Array.isArray(out.checks) && out.checks.length) checks = out.checks as string[];
      const fixing = "fixing" in out && Array.isArray(out.fixing) ? (out.fixing as string[]) : undefined;
      set(id, {
        phase: "making",
        mode,
        started,
        status,
        ...(plan && { kind: plan.kind, aspect: plan.aspect, prompt: plan.prompt }),
        ...((status === "checking" || status === "fixing") && checks.length && { checks }),
        ...(status === "fixing" && fixing && { fixing }),
      });
    }
    fail(id, mode, { error: "It's taking much longer than usual. Try again later.", retry: true });
  } catch {
    fail(id, mode, { error: "Couldn't reach the site. Check your connection and try again.", retry: true });
  }
}
