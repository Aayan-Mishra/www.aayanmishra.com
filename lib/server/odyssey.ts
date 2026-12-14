// Images and videos for "make me an image of…". Bloom's generate_image step makes nothing itself:
// it gives the browser a signed request, and the card in the chat asks the visitor which mode to use:
//  - OdysseyXL, Aayan's SDXL fine-tune (spaces/odysseyxl): photoreal images in seconds.
//  - Odyssey Pro (spaces/odyssey-pro, alpha), his agentic multimodal system: Qwen4 plans an image or
//    a five-second video and MiniMax H3 makes it, from quantised GGUFs on one ZeroGPU GPU. Visitors
//    only see "Odyssey Pro": the card doesn't name the models inside it.
// The card then makes it through app/api/odyssey/route.ts, each step inside that route's 60 seconds.
// Pictures and videos come back as data URLs and go only to the browser.

import { randomBytes } from "node:crypto";
import { ODYSSEY, ODYSSEY_PRO } from "../ai-config";
import { callSpace, startSpaceJob, type GradioFailure } from "./gradio";
import { sign, verify } from "./tickets";

export type Aspect = "square" | "portrait" | "landscape";
/** "either": the visitor didn't say, so Odyssey Pro decides (OdysseyXL only makes images) */
export type Kind = "image" | "video" | "either";
export type Mode = "odysseyxl" | "pro";

/** What Bloom asked for: the prompt it wrote, the shape, image or video, and an OdysseyXL version. */
export type ImageRequest = { prompt: string; aspect?: Aspect; kind: Kind; model?: string };

/** What a generate_image step sends the browser. `mode` is set when there's nothing to choose. */
export type ImageStep = { request: ImageRequest; modes: Mode[]; mode?: Mode; ticket: string } | { error: string; resting?: string };

/** One thing Odyssey Pro checked in what it made (for a video, in its opening frame). */
export type Check = { item: string; ok: boolean; note: string; fixed: boolean };

/** A finished image or video, as the card shows it. */
export type Made = {
  kind: "image" | "video";
  /** a data URL */
  src: string;
  mode: Mode;
  model: string;
  prompt: string;
  seed: number;
  width: number;
  height: number;
  seconds: number;
  /** Odyssey Pro only: what it checked, and how many of those its fix put right */
  checks?: Check[];
  fixed?: number;
  /** Odyssey Pro images only: the full-size original (16 MP) on the Space, kept there for a day. `src` is
   *  a copy at most 2048 px wide, since the original is too big to pass through here. */
  full?: string;
};

/** Something that went wrong, as the card shows it: `retry` offers "Try again". */
/** `resting` says when GPU time is back, if that's why: the card shows its sleeping computer. */
export type Failed = { error: string; retry: boolean; resting?: string };

/** Where an Odyssey Pro job is, as the card shows it. */
export type ProStatus =
  | { status: "waiting" | "planning" }
  | { status: "drawing" | "filming"; kind: "image" | "video"; aspect: Aspect; prompt: string }
  /** checking what it made against the plan's checks; fixing the ones that failed */
  | { status: "checking"; kind: "image" | "video"; aspect: Aspect; prompt: string; checks: string[] }
  | { status: "fixing"; kind: "image" | "video"; aspect: Aspect; prompt: string; checks: string[]; fixing: string[] }
  | { status: "done"; made: Made }
  | ({ status: "error" } & Failed)
  /** this check failed (not the job): the job may still be running, so check again shortly */
  | { status: "unreachable" };

export const xlReady = () => !!process.env.ODYSSEY_SPACE_URL;
export const proReady = () => !!process.env.ODYSSEY_PRO_SPACE_URL;
export const odysseyReady = () => xlReady() || proReady();

export const MODE_NAMES: Record<Mode, string> = { odysseyxl: "OdysseyXL", pro: "Odyssey Pro" };

// MiniMax H3's licence (which Odyssey Pro runs on) doesn't cover the US, the EU, the UK or South Korea,
// so visitors there get OdysseyXL instead, and the Odyssey Pro Space is never asked.
const PRO_EXCLUDED = new Set([
  // United States, with its territories
  "US", "PR", "GU", "VI", "AS", "MP", "UM",
  // United Kingdom
  "GB",
  // Republic of Korea
  "KR",
  // European Union: the 27 member states, then the parts of it that have their own country codes
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU",
  "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
  "GF", "GP", "MQ", "RE", "YT", "MF", "AX",
]);

/** Whether Odyssey Pro may be used for a visitor in `country` (lib/server/request.ts countryOf). */
export const proAllowedIn = (country: string) => !PRO_EXCLUDED.has(country);

/** What Bloom says first when a visitor's request goes to OdysseyXL because of where they are. */
export const PRO_UNAVAILABLE = "Sorry! But Odyssey Pro isn't available in your location; the request has been routed to OdysseyXL.";

const ASPECTS: Aspect[] = ["square", "portrait", "landscape"];
const KINDS: Kind[] = ["image", "video", "either"];
const MODES: Mode[] = ["odysseyxl", "pro"];
/** how long the visitor has to pick a mode */
const MAKE_TTL_MS = 2 * 60 * 60_000;

/** The tool's arguments (or a request the browser sends back), cleaned up. */
export function imageRequest(args: unknown): ImageRequest & { mode?: Mode } {
  const a = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
  const prompt = typeof a.prompt === "string" ? a.prompt.replace(/\s+/g, " ").trim().slice(0, 500) : "";
  const aspect = ASPECTS.includes(a.aspect as Aspect) ? (a.aspect as Aspect) : undefined;
  const kind = KINDS.includes(a.kind as Kind) ? (a.kind as Kind) : "image";
  const model = typeof a.model === "string" && a.model.trim() ? a.model.trim().slice(0, 40) : undefined;
  const mode = MODES.includes(a.mode as Mode) ? (a.mode as Mode) : undefined;
  return { prompt, ...(aspect && { aspect }), kind, ...(model && { model }), ...(mode && { mode }) };
}

const requestFields = (r: ImageRequest) => [r.prompt, r.aspect ?? "", r.kind, r.model ?? ""];

/** The request the browser sent back, if it's exactly one Bloom asked for (and not too long ago). */
export function signedRequest(request: unknown, ticket: unknown): ImageRequest | null {
  const { mode: _, ...r } = imageRequest(request);
  return r.prompt && verify(ticket, "make", requestFields(r)) ? r : null;
}

/** The version for OdysseyXL's label: "OdysseyXL 2.0" when one was asked for. */
export const modelLabel = (model?: string) => {
  const v = model?.match(/\d+(?:\.\d+)?/)?.[0];
  return v ? `OdysseyXL ${v.includes(".") ? v : `${v}.0`}` : "OdysseyXL";
};

/** Runs the tool, which only gets things ready: the step's labels and result, what the model reads, and
 *  `notice`, a line Bloom says first when Odyssey Pro isn't allowed where the visitor is (`proAllowed`). */
/** Odyssey Pro's share of today's GPU time is used up (lib/server/gpu-budget.ts), said word for word. */
export const proResting = (back: string) =>
  `Odyssey Pro has used today's GPU time, so the request has been routed to OdysseyXL. Odyssey Pro is back ${back}.`;

// an earlier reply in the chat may have said Odyssey Pro was rerouted; the model copies it unless told not to
const NOTHING_ROUTED = "Nothing was rerouted this time, whatever an earlier reply said: don't say Odyssey Pro is unavailable, used up or rerouted.";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const NOTICES = new RegExp(
  [escape(PRO_UNAVAILABLE), proResting("\u0000").split("\u0000").map(escape).join("[^.\\n]*")].map((n) => `\\s*${n}`).join("|"),
  "g",
);

/** A past reply without the notices the site added to it word for word. Left in the history, the model
 *  copies them into later replies, even instead of making the next picture. */
export const withoutNotices = (reply: string) => reply.replace(NOTICES, "");

/** Whether each mode may start today without eating into the GPU time held back for Aayan, and when it's back. */
export type Budget = { pro: boolean; xl: boolean; back: string };

export function startImage(args: Record<string, unknown>, { proAllowed = true, budget }: { proAllowed?: boolean; budget?: Budget } = {}) {
  const { mode: asked, ...request } = imageRequest(args);
  const proOpen = proAllowed && (budget?.pro ?? true);
  const xlOpen = xlReady() && (budget?.xl ?? true);
  // where Odyssey Pro isn't allowed, or has used today's GPU time, everything goes to OdysseyXL, which only
  // makes still images
  const notice =
    proReady() && !proOpen && xlOpen && asked !== "odysseyxl" && !request.model
      ? proAllowed
        ? proResting(budget?.back ?? "tomorrow")
        : PRO_UNAVAILABLE
      : undefined;
  if (!proOpen && request.kind !== "image") request.kind = "image";
  const video = request.kind === "video";
  const thing = video ? "a video" : "an image";
  const labels = { label: `Writing ${thing} prompt`, doneLabel: `Wrote ${thing} prompt` };
  const modes = MODES.filter((m) => (m === "odysseyxl" ? xlOpen && !video : proReady() && proOpen));

  if (!request.prompt || !modes.length) {
    const resting = !!budget && ((proReady() && proAllowed && !budget.pro) || (xlReady() && !budget.xl));
    const error = !request.prompt
      ? "There was no prompt, so nothing was made."
      : resting
        ? `Image making has used today's GPU time, so nothing was made. It's back ${budget.back}.`
        : video
        ? "Videos need Odyssey Pro, which isn't connected on this site, so nothing was made. Say you can only make still images here."
        : "Image making isn't connected on this site right now, so nothing was made.";
    const result: ImageStep = { error, ...(resting && request.prompt && { resting: budget.back }) };
    return { ...labels, args: request, result, forModel: { error }, meta: resting ? "Out of GPU time" : "Couldn't start" };
  }

  // naming an OdysseyXL version means OdysseyXL
  const preferred = asked ?? (request.model ? "odysseyxl" : undefined);
  const mode = modes.length === 1 ? modes[0] : preferred && modes.includes(preferred) ? preferred : undefined;
  const ticket = sign("make", requestFields(request), MAKE_TTL_MS);
  const takes = mode === "odysseyxl" ? "a few seconds" : "about a minute";
  const note = notice
    ? `The card is making it now as a still image with OdysseyXL, which takes ${takes}. The visitor has already been told: "${notice}" Don't repeat or reword that, and don't mention their location or GPU time. In one short sentence, say it'll be ready in a few seconds.`
    : mode
      ? `The card is making it now with ${MODE_NAMES[mode]}, which takes ${takes}, and shows it when it's done. In one short sentence, say you're making it with **${MODE_NAMES[mode]}**. ${NOTHING_ROUTED}`
      : `The card is asking the visitor to choose OdysseyXL or Odyssey Pro, and nothing is made until they do. Both are open for this one. In one short sentence, invite them to pick a mode in the card. ${NOTHING_ROUTED}`;

  return {
    ...labels,
    args: request,
    result: { request, modes, ...(mode && { mode }), ticket } as ImageStep,
    forModel: {
      ready: true,
      ...(mode && { mode: MODE_NAMES[mode] }),
      note: `${note} It isn't made yet and you can't see it, so never describe it or say it's finished.`,
    },
    meta: mode ? MODE_NAMES[mode] : "Pick a mode",
    ...(notice && { notice }),
  };
}

// --- Making it (app/api/odyssey/route.ts) --------------------------------------------------------

type Failure = GradioFailure | "unsafe" | "bad_request" | "limited" | "expired" | "unavailable" | "resting";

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
  unavailable: "Odyssey Pro isn't available in your location.",
  resting: "It has used today's GPU time. Try again tomorrow.",
};

export const failed = (why: Failure, message?: string, resting?: string): Failed => ({
  error: message || FAILURES[why],
  ...(why === "resting" && resting && { resting }),
  retry: !["unsafe", "bad_request", "expired", "unavailable", "resting"].includes(why),
});

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** The address of a full-size picture the Space kept, if `path` is exactly the kind it hands out. */
function fullUrl(path: unknown): string | undefined {
  const base = (process.env.ODYSSEY_PRO_SPACE_URL ?? "").replace(/\/+$/, "");
  const p = str(path);
  if (!/^https:\/\/[a-z0-9-]+\.hf\.space$/.test(base)) return undefined;
  if (!/^\/gradio_api\/file=\/[A-Za-z0-9_/.-]+\/[A-Za-z0-9_-]{24,}\.webp$/.test(p) || p.includes("..")) return undefined;
  return base + p;
}

/** a short list of short strings from the Space, at most five */
const strings = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()).slice(0, 5).map((x) => x.slice(0, 160)) : [];
const checksOf = (v: unknown): Check[] =>
  (Array.isArray(v) ? v : [])
    .filter((c): c is Record<string, unknown> => !!c && typeof c === "object" && typeof (c as Record<string, unknown>).item === "string")
    .slice(0, 5)
    .map((c) => ({ item: str(c.item).slice(0, 160), ok: c.ok === true, note: str(c.note).slice(0, 200), fixed: c.fixed === true }));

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
      mode: "odysseyxl",
      model: str(model.name) || "OdysseyXL",
      prompt: str(out.prompt) || r.prompt,
      seed: num(out.seed),
      width: num(out.width),
      height: num(out.height),
      seconds: num(out.seconds),
    },
  };
}

/** Queues an Odyssey Pro job, and returns its id with a ticket for checking on it. */
export async function startPro(r: ImageRequest, signal: AbortSignal): Promise<{ job: string; ticket: string } | Failed> {
  const job = randomBytes(16).toString("hex");
  const want = r.kind === "either" ? "auto" : r.kind;
  const queued = await startSpaceJob(process.env.ODYSSEY_PRO_SPACE_URL, "start", [r.prompt, want, r.aspect ?? "", -1, job], {
    signal,
    timeoutMs: ODYSSEY_PRO.startTimeoutMs,
    tag: "odyssey-pro",
  });
  if ("error" in queued) return failed(queued.error);
  return { job, ticket: sign("poll", [job], ODYSSEY_PRO.jobTtlMs) };
}

export const signedJob = (job: unknown, ticket: unknown) =>
  typeof job === "string" && /^[0-9a-f]{32}$/.test(job) && verify(ticket, "poll", [job]) ? job : null;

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
  const aspect = ASPECTS.includes(out.aspect as Aspect) ? (out.aspect as Aspect) : "landscape";
  const prompt = str(out.prompt);

  switch (out.status) {
    case "waiting":
    case "planning":
      return { status: out.status };
    case "drawing":
    case "filming":
      // while drawing, `stage` says whether it's checking what it drew or fixing it
      if (out.stage === "checking") return { status: "checking", kind, aspect, prompt, checks: strings(out.checks) };
      // the checks being fixed; the full list came with the check before
      if (out.stage === "fixing") return { status: "fixing", kind, aspect, prompt, checks: [], fixing: strings(out.fixing) };
      return { status: out.status, kind, aspect, prompt };
    case "done": {
      const src = str(kind === "video" ? out.video : out.image);
      const ok = kind === "video" ? /^data:video\/mp4;base64,/.test(src) : /^data:image\/(webp|png|jpeg);base64,/.test(src);
      if (!ok) return { status: "error", ...failed("failed") };
      return {
        status: "done",
        made: {
          kind,
          src,
          mode: "pro",
          model: kind === "video" ? "MiniMax H3" : "MiniMax H3-Image",
          prompt,
          seed: num(out.seed),
          width: num(out.width),
          height: num(out.height),
          seconds: num(out.seconds),
          checks: checksOf(out.checks),
          fixed: num(out.fixed),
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
