// POST /api/odyssey: makes what Bloom's generate_image step asked for, in the mode the visitor picked
// in the card (components/chat/image-store.ts). Each request is one step, inside Vercel Hobby's 60 seconds:
//   { action: "xl", request, ticket }   OdysseyXL makes the image (a few seconds)   -> { made } | { error, retry }
//   { action: "pro", request, ticket, megapixels? }  queues an Odyssey Pro job, a picture at that size
//                                                     (4, 8 or 16; 16 if not given) -> { job, ticket } | { error, retry }
//   { action: "poll", job, ticket }     where that job is                            -> ProStatus
//   { action: "pro", request, ticket, quality: true }  Odyssey Pro (quality): the video, as "pro", and then
//   { action: "upscale", file, prompt, ticket }  passes the finished clip to the 2K upscaler -> { job, ticket } | { error, retry }
//   { action: "upscale-poll", job, ticket }      where the upscale is                       -> UpscaleStatus
// The tickets (lib/server/tickets.ts) keep it to prompts Bloom wrote and jobs this route started. Each
// ticket can only start something a few times, a finished job is handed over a few times at most, and
// every limit is shared by all the server's instances (lib/server/rate-limit.ts).

import { backIn, COST, started, visitorsMay } from "@/lib/server/gpu-budget";
import {
  DONE_HANDOVERS,
  IMAGE_LIMITS,
  POLL_LIMITS,
  PRO_LIMITS,
  QUALITY_LIMITS,
  TICKET_STARTS,
  UPSCALE_LIMITS,
} from "@/lib/server/guard";
import { hitsSoFar, limit } from "@/lib/server/rate-limit";
import {
  failed,
  makeXL,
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
import { sameOrigin, visitorOf } from "@/lib/server/request";
import { ODYSSEY_PRO, ODYSSEY_UPSCALE } from "@/lib/ai-config";
import { DEFAULT_MP, isMegapixels } from "@/lib/picture-size";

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
        if (!(await limit("xl", visitor, IMAGE_LIMITS))) return json(failed("limited"), 429);
        if (!(await limit("ticket", String(body.ticket), TICKET_STARTS))) return json(failed("expired"), 403);
        const made = await makeXL(request, req.signal);
        if ("made" in made) started(COST.xl);
        return json(made);
      }
      if (!proReady()) return json(failed("not_connected"));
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
      if (!(await limit(quality ? "quality" : "pro", visitor, quality ? QUALITY_LIMITS : PRO_LIMITS))) return json(failed("limited"), 429);
      if (!(await limit("ticket", String(body.ticket), TICKET_STARTS))) return json(failed("expired"), 403);
      // the size a picture is made at; costs are counted at 16 MP, the most it can be
      const megapixels = !quality && isMegapixels(body.megapixels) ? body.megapixels : DEFAULT_MP;
      const job = await startPro(quality ? { ...request, aspect: "landscape" } : request, req.signal, quality, megapixels);
      if ("job" in job) started(cost);
      return json(job);
    }
    case "poll": {
      const signed = signedJob(body.job, body.ticket);
      if (!signed) return json({ status: "error", ...failed("expired") }, 403);
      if (!(await limit("poll", visitor, POLL_LIMITS))) return json({ status: "unreachable" }, 429);
      if ((await hitsSoFar("done", signed.job, ODYSSEY_PRO.jobTtlMs)) >= DONE_HANDOVERS) return json({ status: "error", ...failed("expired") }, 403);
      const out = await proStatus(signed.job, req.signal, signed.quality);
      if (out.status === "done") {
        await limit("done", signed.job, [{ windowMs: ODYSSEY_PRO.jobTtlMs, max: DONE_HANDOVERS }]);
        // only the Playground counts GPU time for each person
        delete out.made.gpuSeconds;
      }
      return json(out);
    }
    case "upscale": {
      const clip = signedUpscale(body.file, body.prompt, body.ticket);
      if (!clip) return json(failed("expired"), 403);
      if (!qualityReady()) return json(failed("not_connected"));
      if (!(await visitorsMay(COST.upscale))) {
        const back = await backIn();
        return json(failed("resting", `The 2K upscaler has used today's GPU time. It's back ${back}.`, back));
      }
      if (!(await limit("upscale", visitor, UPSCALE_LIMITS))) return json(failed("limited"), 429);
      if (!(await limit("upscale-ticket", String(body.ticket), [{ windowMs: ODYSSEY_UPSCALE.ticketTtlMs, max: 2 }])))
        return json(failed("expired"), 403);
      const job = await startUpscale(clip.file, clip.prompt, req.signal);
      if ("job" in job) started(COST.upscale);
      return json(job);
    }
    case "upscale-poll": {
      const job = signedUpscaleJob(body.job, body.ticket);
      if (!job) return json({ status: "error", ...failed("expired") }, 403);
      if (!(await limit("poll", visitor, POLL_LIMITS))) return json({ status: "unreachable" }, 429);
      return json(await upscaleStatus(job, req.signal));
    }
    default:
      return json({ error: "Bad request." }, 400);
  }
}
