// POST /api/odyssey: makes what Bloom's generate_image step asked for, in the mode the visitor picked
// in the card (components/chat/image-store.ts). Each request is one step, inside Vercel Hobby's 60 seconds:
//   { action: "xl", request, ticket }   OdysseyXL makes the image (a few seconds)   -> { made } | { error, retry }
//   { action: "pro", request, ticket }  queues an Odyssey Pro job                   -> { job, ticket } | { error, retry }
//   { action: "poll", job, ticket }     where that job is                            -> ProStatus
// The tickets (lib/server/tickets.ts) keep it to prompts Bloom wrote and jobs this route started.

import { backIn, COST, started, visitorsMay } from "@/lib/server/gpu-budget";
import { allowImage, allowPoll, allowPro } from "@/lib/server/guard";
import { failed, makeXL, proAllowedIn, proReady, proStatus, signedJob, signedRequest, startPro, xlReady } from "@/lib/server/odyssey";
import { countryOf, sameOrigin, visitorOf } from "@/lib/server/request";

export const maxDuration = 60;

/** a request, its ticket and a job id: never more than a few KB */
const MAX_BODY_CHARS = 8_000;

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
      // Odyssey Pro decides "either" itself, so count it as the dearer video
      const cost = request.kind === "image" ? COST.proImage : COST.proVideo;
      if (!(await visitorsMay(cost))) {
        const back = await backIn();
        return json(failed("resting", `Odyssey Pro has used today's GPU time. It's back ${back}.`, back));
      }
      if (!allowPro(visitor)) return json(failed("limited"), 429);
      const job = await startPro(request, req.signal);
      if ("job" in job) started(cost);
      return json(job);
    }
    case "poll": {
      const job = signedJob(body.job, body.ticket);
      if (!job) return json({ status: "error", ...failed("expired") }, 403);
      if (!allowPoll(visitor)) return json({ status: "unreachable" }, 429);
      return json(await proStatus(job, req.signal));
    }
    default:
      return json({ error: "Bad request." }, 400);
  }
}
