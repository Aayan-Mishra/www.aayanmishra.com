// POST /api/odyssey: makes what Bloom's generate_image step asked for, in the mode the visitor picked
// in the card (components/chat/image-store.ts). Each request is one step, inside Vercel Hobby's 60 seconds:
//   { action: "xl", request, ticket }   OdysseyXL makes the image (a few seconds)   -> { made } | { error, retry }
//   { action: "pro", request, ticket }  queues an Odyssey Pro job                   -> { job, ticket } | { error, retry }
//   { action: "poll", job, ticket }     where that job is                            -> ProStatus
//   { action: "pro", request, ticket, quality: true }  Odyssey Pro (quality): the video, as "pro", and then
//   { action: "upscale", file, prompt, ticket }  passes the finished clip to the 2K upscaler -> { job, ticket } | { error, retry }
//   { action: "upscale-poll", job, ticket }      where the upscale is                       -> UpscaleStatus
// The tickets (lib/server/tickets.ts) keep it to prompts Bloom wrote and jobs this route started.

import { backIn, COST, started, visitorsMay } from "@/lib/server/gpu-budget";
import { allowImage, allowPoll, allowPro, allowQuality, allowUpscale } from "@/lib/server/guard";
import {
  failed,
  makeXL,
  proAllowedIn,
  proReady,
  proStatus,
  qualityReady,
  signedJob,
  signedRequest,
  signedUpscale,
  signedUpscaleJob,
  startPro,
  startUpscale,
  upscaleStatus,
  xlReady,
} from "@/lib/server/odyssey";
import { countryOf, sameOrigin, visitorOf } from "@/lib/server/request";

export const maxDuration = 60;

/** a request, its ticket and a job id, or a clip's path and its prompt: never more than a few KB */
const MAX_BODY_CHARS = 16_000;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "Not allowed." }, 403);
  const text = await req.text();
  if (text.length > MAX_BODY_CHARS) return json({ error: "Too large." }, 413);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text);
    if (!body || typeof body !== "object") throw new Error();
  } catch {
    return json({ error: "Bad request." }, 400);
  }
  const visitor = visitorOf(req);

  switch (body.action) {
    case "xl":
    case "pro": {
      const request = signedRequest(body.request, body.ticket);
      if (!request) return json(failed("expired"), 403);
      if (body.action === "xl") {
        if (!xlReady() || request.kind === "video") return json(failed("not_connected"));
        if (!(await visitorsMay(COST.xl))) {
          const back = await backIn();
          return json(failed("resting", `OdysseyXL has used today's GPU time. It's back ${back}.`, back));
        }
        if (!allowImage(visitor)) return json(failed("limited"), 429);
        const made = await makeXL(request, req.signal);
        if ("made" in made) started(COST.xl);
        return json(made);
      }
      if (!proReady()) return json(failed("not_connected"));
      // the chat never offers Odyssey Pro where it isn't allowed; this stops a request sent by hand
      if (!proAllowedIn(countryOf(req))) return json(failed("unavailable"), 403);
      // quality: a landscape video, then its 2K upscale, so there must be room for both
      const quality = body.quality === true;
      if (quality && (!qualityReady() || request.kind !== "video" || (request.aspect && request.aspect !== "landscape")))
        return json(failed("bad_request"), 400);
      // Odyssey Pro decides "either" itself, so count it as the dearer video
      const cost = request.kind === "image" ? COST.proImage : COST.proVideo;
      if (!(await visitorsMay(quality ? cost + COST.upscale : cost))) {
        const back = await backIn();
        return json(failed("resting", `Odyssey Pro has used today's GPU time. It's back ${back}.`, back));
      }
      if (!(quality ? allowQuality(visitor) : allowPro(visitor))) return json(failed("limited"), 429);
      const job = await startPro(quality ? { ...request, aspect: "landscape" } : request, req.signal, quality);
      if ("job" in job) started(cost);
      return json(job);
    }
    case "poll": {
      const signed = signedJob(body.job, body.ticket);
      if (!signed) return json({ status: "error", ...failed("expired") }, 403);
      if (!allowPoll(visitor)) return json({ status: "unreachable" }, 429);
      return json(await proStatus(signed.job, req.signal, signed.quality));
    }
    case "upscale": {
      const clip = signedUpscale(body.file, body.prompt, body.ticket);
      if (!clip) return json(failed("expired"), 403);
      if (!qualityReady()) return json(failed("not_connected"));
      if (!proAllowedIn(countryOf(req))) return json(failed("unavailable"), 403);
      if (!(await visitorsMay(COST.upscale))) {
        const back = await backIn();
        return json(failed("resting", `The 2K upscaler has used today's GPU time. It's back ${back}.`, back));
      }
      if (!allowUpscale(visitor)) return json(failed("limited"), 429);
      const job = await startUpscale(clip.file, clip.prompt, req.signal);
      if ("job" in job) started(COST.upscale);
      return json(job);
    }
    case "upscale-poll": {
      const job = signedUpscaleJob(body.job, body.ticket);
      if (!job) return json({ status: "error", ...failed("expired") }, 403);
      if (!allowPoll(visitor)) return json({ status: "unreachable" }, 429);
      return json(await upscaleStatus(job, req.signal));
    }
    default:
      return json({ error: "Bad request." }, 400);
  }
}
