// Aayan's two image and video systems, each on its own Hugging Face Space:
//  - OdysseyXL, his SDXL fine-tune (spaces/odysseyxl): photoreal images in seconds, for "make me an image
//    of…" in the chat. Bloom's generate_image step makes nothing itself: it gives the browser a signed
//    request, and the card in the chat makes it through app/api/odyssey/route.ts.
//  - Odyssey Pro (spaces/odyssey-pro, alpha), his agentic multimodal system: it plans an image or a
//    five-second video and makes it. It's only in Odyssey Playground (app/playground/make/route.ts), for people
//    let in: nothing Bloom does, and no public route, can start it.
// Pictures come back to the browser as data URLs; the Playground's go to its Library.

import { randomBytes } from "node:crypto";
import { ODYSSEY, ODYSSEY_PRO, ODYSSEY_UPSCALE } from "../ai-config";
import { DEFAULT_MP, type Megapixels } from "../picture-size";
import type { ProjectDraft } from "../playground-projects";
import { callSpace, fetchSpaceFile, startSpaceJob, uploadToSpace, type GradioFailure } from "./gradio";
import { sign, verify } from "./tickets";

export type Aspect = "square" | "portrait" | "landscape";
/** "either": they didn't say, so Odyssey Pro decides (OdysseyXL only makes images) */
export type Kind = "image" | "video" | "either";

/** What to make: the prompt (Bloom's, or their own in the Playground), the shape, and image or video. (`model` is from when the
 *  OdysseyXL Space had several versions; it's no longer offered, and the Space ignores it.) */
export type ImageRequest = { prompt: string; aspect?: Aspect; kind: Kind; model?: string };

/** What a generate_image step sends the browser. */
export type ImageStep = { request: ImageRequest; ticket: string } | { error: string; resting?: string };

/** A finished image or video. */
export type Made = {
  kind: "image" | "video";
  /** a data URL */
  src: string;
  /** OdysseyXL only: which version made it, e.g. "OdysseyXL 3.0" */
  model?: string;
  prompt: string;
  seed: number;
  width: number;
  height: number;
  seconds: number;
  /** Odyssey Pro images only: the full-size original (up to 16 MP) on the Space, kept there for a day. `src` is
   *  a copy at most 2048 px wide, since the original is too big to pass through here. */
  full?: string;
  /** Odyssey Pro only: about how much of the day's GPU allowance it used, from how long the Space says
   *  each step took (filming, on the full GPU, counts twice); absent if the Space didn't say */
  gpuSeconds?: number;
};

/** Something that went wrong, as the card shows it: `retry` offers "Try again". */
/** `resting` says when GPU time is back, if that's why: the card shows its sleeping computer. */
export type Failed = { error: string; retry: boolean; resting?: string };

/** Where an Odyssey Pro job is. */
export type ProStatus =
  | { status: "waiting" | "planning" }
  /** "drawing" covers checking what it drew and fixing it too */
  | { status: "drawing" | "filming"; kind: "image" | "video" }
  | { status: "done"; made: Made }
  | ({ status: "error" } & Failed)
  /** this check failed (not the job): the job may still be running, so check again shortly */
  | { status: "unreachable" };

export const xlReady = () => !!process.env.ODYSSEY_SPACE_URL;
export const proReady = () => !!process.env.ODYSSEY_PRO_SPACE_URL;
/** Redrawing the Playground's videos at 2K needs both Spaces, and is switched on with ODYSSEY_QUALITY=on */
export const qualityReady = () => xlReady() && proReady() && process.env.ODYSSEY_QUALITY === "on";

const ASPECTS: Aspect[] = ["square", "portrait", "landscape"];
const KINDS: Kind[] = ["image", "video", "either"];
/** how long the card can start it for, and try again after a failure */
const MAKE_TTL_MS = 2 * 60 * 60_000;

/** The tool's arguments (or a request the browser sends back), cleaned up. The Playground, where people write
 *  their own, takes longer ones (`maxPrompt`). */
export function imageRequest(args: unknown, maxPrompt = 500): ImageRequest {
  const a = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
  const prompt = typeof a.prompt === "string" ? a.prompt.replace(/\s+/g, " ").trim().slice(0, maxPrompt) : "";
  const aspect = ASPECTS.includes(a.aspect as Aspect) ? (a.aspect as Aspect) : undefined;
  const kind = KINDS.includes(a.kind as Kind) ? (a.kind as Kind) : "image";
  const model = typeof a.model === "string" && a.model.trim() ? a.model.trim().slice(0, 40) : undefined;
  return { prompt, ...(aspect && { aspect }), kind, ...(model && { model }) };
}

const requestFields = (r: ImageRequest) => [r.prompt, r.aspect ?? "", r.kind, r.model ?? ""];

/** The request the browser sent back, if it's exactly one Bloom asked for (and not too long ago). */
export function signedRequest(request: unknown, ticket: unknown): ImageRequest | null {
  const r = imageRequest(request);
  return r.prompt && verify(ticket, "make", requestFields(r)) ? r : null;
}

/** Runs the tool, which only gets things ready: the step's labels and result, and what the model reads.
 *  Always a still image from OdysseyXL, whatever was asked for. `open` is false once OdysseyXL has used the GPU
 *  time visitors get today, which is back `back`. */
export function startImage(args: Record<string, unknown>, { open, back }: { open: boolean; back: string }) {
  const request: ImageRequest = { ...imageRequest(args), kind: "image" };
  const labels = { label: "Writing an image prompt", doneLabel: "Wrote an image prompt" };

  if (!request.prompt || !xlReady() || !open) {
    const resting = !!request.prompt && xlReady();
    const error = !request.prompt
      ? "There was no prompt, so nothing was made."
      : resting
        ? `Image making has used today's GPU time, so nothing was made. It's back ${back}.`
        : "Image making isn't connected on this site right now, so nothing was made.";
    const result: ImageStep = { error, ...(resting && { resting: back }) };
    return { ...labels, args: request, result, forModel: { error }, meta: resting ? "Out of GPU time" : "Couldn't start" };
  }

  const result: ImageStep = { request, ticket: sign("make", requestFields(request), MAKE_TTL_MS) };
  return {
    ...labels,
    args: request,
    result,
    forModel: {
      ready: true,
      model: "OdysseyXL",
      note: "The card is making it now with OdysseyXL, which takes a few seconds, and shows it when it's done. In one short sentence, say you're making it with **OdysseyXL**. It's a still image. It isn't made yet and you can't see it, so never describe it or say it's finished.",
    },
    meta: "OdysseyXL",
  };
}

// --- Making it (app/api/odyssey/route.ts, app/playground/make/route.ts) ------------------------------

type Failure = GradioFailure | "unsafe" | "bad_request" | "limited" | "expired" | "resting" | "warming";

const FAILURES: Record<Failure, string> = {
  not_connected: "It isn't connected on this site right now.",
  unsafe: "The safety check refused that one.",
  bad_request: "That one couldn't be made.",
  quota: "It's out of GPU time for today. Try again tomorrow.",
  busy: "It's busy right now. Try again in a minute.",
  timeout: "It took too long, probably while starting up. Try again in a minute.",
  failed: "It couldn't be made just now.",
  limited: "You've made a few in the last few minutes. Try again in a little while.",
  expired: "This request has expired. Ask Bloom again.",
  resting: "It has used today's GPU time. Try again tomorrow.",
  warming: "The 2K upscaler is still getting ready. Try again later.",
};

export const failed = (why: Failure, message?: string, resting?: string): Failed => ({
  error: message || FAILURES[why],
  ...(why === "resting" && resting && { resting }),
  retry: !["unsafe", "bad_request", "expired", "resting"].includes(why),
});

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** About how much of the allowance a finished Odyssey Pro job used, from its `timings`: [{ step, seconds }],
 *  with filming counted twice; undefined if it didn't say. */
function gpuSecondsOf(timings: unknown): number | undefined {
  if (!Array.isArray(timings) || !timings.length) return undefined;
  let total = 0;
  for (const t of timings as Record<string, unknown>[]) {
    const seconds = num(t?.seconds);
    if (seconds < 0 || seconds > 3600) return undefined;
    total += t?.step === "film" ? seconds * 2 : seconds;
  }
  return Math.ceil(total);
}

/** The address of a full-size picture the Space kept, if `path` is exactly the kind it hands out. */
function fullUrl(path: unknown): string | undefined {
  const base = (process.env.ODYSSEY_PRO_SPACE_URL ?? "").replace(/\/+$/, "");
  const p = str(path);
  if (!/^https:\/\/[a-z0-9-]+\.hf\.space$/.test(base)) return undefined;
  if (!/^\/gradio_api\/file=\/[A-Za-z0-9_/.-]+\/[A-Za-z0-9_-]{24,}\.webp$/.test(p) || p.includes("..")) return undefined;
  return base + p;
}

/** The 16 MP original of an Odyssey Pro picture (`Made.full`), fetched from its Space for the
 *  Playground's Library. Null if it's gone, too big, or not one of the Space's own pictures. */
export async function fetchFull(full: string, signal: AbortSignal): Promise<ArrayBuffer | null> {
  const base = (process.env.ODYSSEY_PRO_SPACE_URL ?? "").replace(/\/+$/, "");
  const path = full.startsWith(`${base}/`) ? full.slice(base.length) : "";
  if (!path || fullUrl(path) !== full) return null;
  const got = await fetchSpaceFile(process.env.ODYSSEY_PRO_SPACE_URL, path, {
    signal,
    timeoutMs: ODYSSEY_PRO.fullTimeoutMs,
    tag: "odyssey-pro",
    maxBytes: ODYSSEY_PRO.fullMaxBytes,
  });
  return "bytes" in got ? got.bytes : null;
}

/** OdysseyXL makes the image in one call to its Space. */
export async function makeXL(r: ImageRequest, signal: AbortSignal): Promise<{ made: Made } | Failed> {
  const called = await callSpace(process.env.ODYSSEY_SPACE_URL, "generate", [r.prompt, r.model ?? "", "", r.aspect ?? "square", 0, 0, -1], {
    signal,
    timeoutMs: ODYSSEY.timeoutMs,
    tag: "odyssey",
  });
  if ("error" in called) return failed(called.error);

  const out = called.output as Record<string, unknown> | undefined;
  if (!out || typeof out !== "object") return failed("failed");
  if (typeof out.error === "string") return failed(out.error.startsWith("unsafe") ? "unsafe" : "bad_request", str(out.message));
  if (!/^data:image\/(webp|png|jpeg);base64,/.test(str(out.image))) return failed("failed");
  const model = (out.model ?? {}) as Record<string, unknown>;
  return {
    made: {
      kind: "image",
      src: str(out.image),
      model: str(model.name) || "OdysseyXL",
      prompt: str(out.prompt) || r.prompt,
      seed: num(out.seed),
      width: num(out.width),
      height: num(out.height),
      seconds: num(out.seconds),
    },
  };
}

type Picture = { bytes: ArrayBuffer; type: string; name: string };

/** A project as the Space reads it. A character's `picture` says which of the references shows them, counting
 *  from 1. */
type SentProject = Omit<ProjectDraft, "characters"> & { characters: { name: string; description: string; picture?: number }[] };

/** What a Playground request can bring with it: the project it's made in, whose characters, setting and look
 *  it keeps, and either a picture for a video to start from, or reference pictures to base it on, each with
 *  whether Odyssey Pro made it (so its watermark isn't copied). */
export type ProExtras = { project?: SentProject; picture?: Picture; references?: (Picture & { made: boolean })[] };

/** Queues an Odyssey Pro job, and returns its id. Only the Playground may call this, once it has checked who's
 *  asking (app/playground/make/route.ts). */
export async function startPro(
  r: ImageRequest,
  signal: AbortSignal,
  megapixels: Megapixels = DEFAULT_MP,
  { project, picture, references = [] }: ProExtras = {},
): Promise<{ job: string } | Failed> {
  /** sends it a picture, for the job to read and delete */
  const upload = async ({ bytes, name, type }: Picture) => {
    const uploaded = await uploadToSpace(process.env.ODYSSEY_PRO_SPACE_URL, bytes, name, type, {
      signal,
      timeoutMs: ODYSSEY_PRO.uploadTimeoutMs,
      tag: "odyssey-pro",
    });
    return "error" in uploaded ? uploaded : { file: { path: uploaded.path, meta: { _type: "gradio.FileData" } } };
  };
  const job = randomBytes(16).toString("hex");
  const want = picture ? "video" : r.kind === "either" ? "auto" : r.kind;
  const inputs: unknown[] = [r.prompt, want, r.aspect ?? "", -1, job, megapixels];
  let api = "start";
  const kept = project ? JSON.stringify({ name: project.name, setting: project.setting, look: project.look, characters: project.characters }) : "";
  if (references.length) {
    api = "start_references";
    const files: unknown[] = [];
    for (const sent of await Promise.all(references.map(upload))) {
      if ("error" in sent) return failed(sent.error);
      files.push(sent.file);
    }
    inputs.push(kept, files, JSON.stringify(references.map((r) => r.made)));
  } else if (project || picture) {
    api = "start_project";
    const sent = picture ? await upload(picture) : { file: null };
    if ("error" in sent) return failed(sent.error);
    inputs.push(kept, sent.file);
  }
  const queued = await startSpaceJob(process.env.ODYSSEY_PRO_SPACE_URL, api, inputs, {
    signal,
    timeoutMs: ODYSSEY_PRO.startTimeoutMs,
    tag: "odyssey-pro",
  });
  if ("error" in queued) return failed(queued.error);
  return { job };
}

const PRO_FAILURES: Record<string, Failure> = {
  unsafe_prompt: "unsafe",
  unsafe_image: "unsafe",
  bad_request: "bad_request",
  quota: "quota",
};

/** Where an Odyssey Pro job is. */
export async function proStatus(job: string, signal: AbortSignal): Promise<ProStatus> {
  const called = await callSpace(process.env.ODYSSEY_PRO_SPACE_URL, "result", [job], {
    signal,
    timeoutMs: ODYSSEY_PRO.pollTimeoutMs,
    tag: "odyssey-pro",
  });
  if ("error" in called) return called.error === "quota" ? { status: "error", ...failed("quota") } : { status: "unreachable" };
  const out = (called.output ?? {}) as Record<string, unknown>;
  const kind = out.kind === "video" ? "video" : "image";

  switch (out.status) {
    case "waiting":
    case "planning":
      return { status: out.status };
    case "drawing":
    case "filming":
      return { status: out.status, kind };
    case "done": {
      const src = str(kind === "video" ? out.video : out.image);
      const ok = kind === "video" ? /^data:video\/mp4;base64,/.test(src) : /^data:image\/(webp|png|jpeg);base64,/.test(src);
      if (!ok) return { status: "error", ...failed("failed") };
      return {
        status: "done",
        made: {
          kind,
          src,
          prompt: str(out.prompt),
          seed: num(out.seed),
          width: num(out.width),
          height: num(out.height),
          seconds: num(out.seconds),
          ...(gpuSecondsOf(out.timings) !== undefined && { gpuSeconds: gpuSecondsOf(out.timings) }),
          ...(kind === "image" && fullUrl(out.full) && { full: fullUrl(out.full) }),
        },
      };
    }
    default: {
      const why = PRO_FAILURES[str(out.error)] ?? "failed";
      // the Space's own messages are written for visitors; keep only those for refusals
      return { status: "error", ...failed(why, why === "unsafe" || out.error === "no_plan" ? str(out.message) : undefined) };
    }
  }
}

// --- 2K upscaling (the Playground's videos) -------------------------------------------------------

const CLIP_PATH = /^\/gradio_api\/file=\/[A-Za-z0-9_/.-]+\/[A-Za-z0-9_-]{24,}\.mp4$/;

/** A clip path a Space gave, if it's one of its own kept clips. */
function clipPath(path: unknown): string | undefined {
  const p = str(path);
  return CLIP_PATH.test(p) && !p.includes("..") ? p : undefined;
}

/** Uploads a clip's bytes to the OdysseyXL Space and starts its 2K upscale: one kept in
 *  someone's Playground Library. */
export async function startUpscaleOf(bytes: ArrayBuffer, prompt: string, signal: AbortSignal): Promise<{ job: string } | Failed> {
  if (bytes.byteLength > ODYSSEY_UPSCALE.maxBytes) return failed("bad_request");
  const uploaded = await uploadToSpace(process.env.ODYSSEY_SPACE_URL, bytes, "odyssey-pro.mp4", "video/mp4", {
    signal,
    timeoutMs: ODYSSEY_UPSCALE.uploadTimeoutMs,
    tag: "odysseyxl",
  });
  if ("error" in uploaded) return failed(uploaded.error);
  const job = randomBytes(16).toString("hex");
  const video = { path: uploaded.path, meta: { _type: "gradio.FileData" } };
  const queued = await startSpaceJob(process.env.ODYSSEY_SPACE_URL, "upscale_start", [video, prompt, -1, job], {
    signal,
    timeoutMs: ODYSSEY_UPSCALE.startTimeoutMs,
    tag: "odysseyxl",
  });
  if ("error" in queued) return failed(queued.error);
  return { job };
}

const UPSCALE_FAILURES: Record<string, Failure> = {
  not_ready: "warming",
  unsafe_prompt: "unsafe",
  unsafe_video: "unsafe",
  bad_request: "bad_request",
  quota: "quota",
};

/** Where a 2K upscale is, with the finished clip's path on the OdysseyXL Space (kept on the server). */
export type UpscaleOutcome =
  | { status: "waiting" | "upscaling" }
  | { status: "done"; path: string; width: number; height: number; seconds: number }
  | ({ status: "error" } & Failed)
  | { status: "unreachable" };

export async function upscaleOutcome(job: string, signal: AbortSignal): Promise<UpscaleOutcome> {
  const called = await callSpace(process.env.ODYSSEY_SPACE_URL, "upscale_result", [job], {
    signal,
    timeoutMs: ODYSSEY_UPSCALE.pollTimeoutMs,
    tag: "odysseyxl",
  });
  if ("error" in called) return called.error === "quota" ? { status: "error", ...failed("quota") } : { status: "unreachable" };
  const out = (called.output ?? {}) as Record<string, unknown>;
  if (out.status === "waiting" || out.status === "upscaling") return { status: out.status };
  if (out.status === "done") {
    const path = clipPath(out.video);
    if (!path) return { status: "error", ...failed("failed") };
    return { status: "done", path, width: num(out.width), height: num(out.height), seconds: num(out.seconds) };
  }
  const why = UPSCALE_FAILURES[str(out.error)] ?? "failed";
  return { status: "error", ...failed(why, why === "unsafe" ? str(out.message) : undefined) };
}

/** A finished 2K clip's bytes, from the OdysseyXL Space, for the Playground's Library. */
export async function fetchUpscaled(path: string, signal: AbortSignal): Promise<ArrayBuffer | null> {
  if (clipPath(path) !== path) return null;
  const got = await fetchSpaceFile(process.env.ODYSSEY_SPACE_URL, path, {
    signal,
    timeoutMs: ODYSSEY_UPSCALE.keepTimeoutMs,
    tag: "odysseyxl",
    maxBytes: ODYSSEY_UPSCALE.keepMaxBytes,
  });
  return "bytes" in got ? got.bytes : null;
}
