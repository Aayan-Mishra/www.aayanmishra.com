// POST /api/odyssey: makes the picture Bloom's generate_image step asked for, with OdysseyXL, for the card in
// the chat (components/chat/image-store.ts):
//   { action: "xl", request, ticket }   -> { made } | { error, retry }
// The ticket (lib/server/tickets.ts) keeps it to prompts Bloom wrote, and each one can only be used a few
// times. Every limit is shared by all the server's instances (lib/server/rate-limit.ts).
//
// It's public, so it must never reach Odyssey Pro: that's only for people let in to Odyssey Playground, through
// app/playground/make/route.ts, which checks who's asking.

import { backIn, COST, started, visitorsMay } from "@/lib/server/gpu-budget";
import { IMAGE_LIMITS, TICKET_STARTS } from "@/lib/server/guard";
import { limit } from "@/lib/server/rate-limit";
import { failed, makeXL, signedRequest, xlReady } from "@/lib/server/odyssey";
import { sameOrigin, visitorOf } from "@/lib/server/request";

export const maxDuration = 60;

/** a request and its ticket: never more than a few KB */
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
  // a page opened before Odyssey Pro left the chat may still ask for it, or check on something it was making
  if (body.action !== "xl")
    return json({ status: "error", ...failed("bad_request", "Bloom only makes pictures with OdysseyXL now. Odyssey Pro is in Odyssey Playground.") }, 400);

  const request = signedRequest(body.request, body.ticket);
  if (!request) return json(failed("expired"), 403);
  if (!xlReady() || request.kind === "video") return json(failed("not_connected"));
  if (!(await visitorsMay(COST.xl))) {
    const back = await backIn();
    return json(failed("resting", `OdysseyXL has used today's GPU time. It's back ${back}.`, back));
  }
  if (!(await limit("xl", visitorOf(req), IMAGE_LIMITS))) return json(failed("limited"), 429);
  if (!(await limit("ticket", String(body.ticket), TICKET_STARTS))) return json(failed("expired"), 403);
  const made = await makeXL(request, req.signal);
  if ("made" in made) started(COST.xl);
  return json(made);
}
