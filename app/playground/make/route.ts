// POST /playground/make: makes something with Odyssey Pro for someone let in to the Playground, and saves
// it to their Library (lib/server/library.ts). Each request is one step, inside Vercel Hobby's 60 seconds:
//   { action: "make", prompt, kind, aspect }  queues the job       -> { job, ticket } | { error, retry }
//   { action: "2k", id }                      redraws one of their videos at 2560×1440 (when 2K is on)
//                                                                  -> { job, ticket } | { error, retry }
//   { action: "poll", job, ticket }           where that job is    -> { status }, and when it's done,
//                                             saves it             -> { status: "done", item }
// Unlike Bloom's cards (app/api/odyssey), people write their own prompts here, so what lets them in is
// being signed in and let in. The ticket ties a job to the person who started it. Each person also has a
// daily share of the GPU time (lib/server/gpu-share.ts): starting something books it, and a finished job
// gives back what it didn't use. Every limit here is per account and shared by all the server's instances
// (lib/server/rate-limit.ts), and a job that's already in someone's Library is answered from there,
// never fetched again.

import { backIn, COST, started, visitorsMay } from "@/lib/server/gpu-budget";
import { DONE_HANDOVERS, POLL_LIMITS, PRO_LIMITS } from "@/lib/server/guard";
import { hitsSoFar, limit } from "@/lib/server/rate-limit";
import { attach, book, SHARE_SECONDS, settle, shareLeft, unbook } from "@/lib/server/gpu-share";
import { LIBRARY_LIMIT_BYTES, libraryUsed, myVideo, save2K, savedItem, saveMade } from "@/lib/server/library";
import {
  fetchUpscaled,
  imageRequest,
  proReady,
  proStatus,
  qualityReady,
  startPro,
  startUpscaleOf,
  upscaleOutcome,
} from "@/lib/server/odyssey";
import { getAccess } from "@/lib/server/playground-access";
import { sameOrigin } from "@/lib/server/request";
import { storageReady } from "@/lib/server/storage";
import { sign, verify } from "@/lib/server/tickets";
import { ODYSSEY_PRO, ODYSSEY_UPSCALE } from "@/lib/ai-config";

export const maxDuration = 60;

const MAX_BODY_CHARS = 4_000;
/** leave room for at least one more video (or 2K video) before saying the Library is full */
const ROOM_NEEDED = 25 * 1024 * 1024;
const ROOM_NEEDED_2K = 50 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const oops = (error: string, retry = true, status = 200, extra?: Record<string, unknown>) => json({ error, retry, ...extra }, status);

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

  const access = await getAccess();
  if (access.state !== "in") return oops("Sign in to the Playground again.", false, 401);
  const me = access.userId;
  const isAdmin = access.viewer.isAdmin;

  if (body.action === "make") {
    if (!proReady()) return oops("Odyssey Pro isn't connected right now.", false);
    if (!storageReady()) return oops("The Library isn't set up yet, so nothing can be saved.", false);

    const kind = body.kind === "image" || body.kind === "video" ? body.kind : "either";
    const request = imageRequest({ prompt: body.prompt, kind, aspect: body.aspect });
    if (!request.prompt) return oops("Describe what to make first.", false, 400);

    try {
      if ((await libraryUsed()) > LIBRARY_LIMIT_BYTES - ROOM_NEEDED)
        return oops("Your Library is full. Delete a few things to make room.", false);
    } catch {
      return oops("Couldn't check your Library. Try again in a minute.");
    }

    const cost = request.kind === "image" ? COST.proImage : COST.proVideo;
    if (!(await visitorsMay(cost))) {
      const back = await backIn();
      return oops(`Odyssey Pro has used today's GPU time. It's back ${back}.`, false, 200, { resting: back });
    }
    if (!(await limit("pg-make", me, PRO_LIMITS))) return oops("You've made a few in the last few minutes. Try again in a little while.", true, 429);
    const booked = await book(me, isAdmin, cost);
    if (!booked.ok) return shareRefused(booked.why, me, request.kind === "image" ? "image" : "video");

    const job = await startPro(request, req.signal);
    if (!("job" in job)) {
      await unbook(booked.id);
      return oops(job.error, job.retry);
    }
    await attach(booked.id, job.job);
    started(cost);
    return json({ job: job.job, ticket: sign("playground-poll", [job.job, me], ODYSSEY_PRO.jobTtlMs) });
  }

  if (body.action === "2k") {
    if (!qualityReady()) return oops("2K isn't switched on yet.", false);
    if (!storageReady()) return oops("The Library isn't set up yet, so nothing can be saved.", false);
    const id = typeof body.id === "string" && UUID.test(body.id) ? body.id : null;
    if (!id) return oops("Bad request.", false, 400);

    try {
      if ((await libraryUsed()) > LIBRARY_LIMIT_BYTES - ROOM_NEEDED_2K)
        return oops("Your Library is too full for a 2K video. Delete a few things to make room.", false);
    } catch {
      return oops("Couldn't check your Library. Try again in a minute.");
    }
    if (!(await visitorsMay(COST.upscale))) {
      const back = await backIn();
      return oops(`There isn't enough GPU time left today for 2K. It's back ${back}.`, false, 200, { resting: back });
    }
    if (!isAdmin && COST.upscale > SHARE_SECONDS)
      return oops(`2K uses about ${Math.ceil(COST.upscale / 60)} min of GPU time, more than your share of ${Math.round(SHARE_SECONDS / 60)} min a day.`, false);
    if (!(await limit("pg-make", me, PRO_LIMITS))) return oops("You've made a few in the last few minutes. Try again in a little while.", true, 429);

    const video = await myVideo(me, id);
    if (!video) return oops("That video couldn't be found in your Library.", false, 404);
    if (video.width >= 2560) return oops("That one's already 2K.", false);
    const booked = await book(me, isAdmin, COST.upscale);
    if (!booked.ok) return shareRefused(booked.why, me, "2k");
    const job = await startUpscaleOf(video.bytes, video.prompt, req.signal);
    if (!("job" in job)) {
      await unbook(booked.id);
      return oops(job.error, job.retry);
    }
    await attach(booked.id, job.job);
    started(COST.upscale);
    // the 2K version is saved with what was asked for and how long it is (signed, sent back with each
    // check); its size comes from the Space
    const echo = { prompt: video.prompt, seconds: String(video.seconds) };
    return json({ job: job.job, ticket: sign("playground-2k", [job.job, me, echo.prompt, echo.seconds], ODYSSEY_UPSCALE.jobTtlMs), echo });
  }

  if (body.action === "poll") {
    const job = typeof body.job === "string" && /^[0-9a-f]{32}$/.test(body.job) ? body.job : null;
    const from = typeof body.prompt === "string" && typeof body.seconds === "string" ? { prompt: body.prompt, seconds: body.seconds } : null;
    const twoK = !!job && !!from && verify(body.ticket, "playground-2k", [job, me, from.prompt, from.seconds]);
    if (!job || (!twoK && !verify(body.ticket, "playground-poll", [job, me]))) return json({ status: "error", error: "This one has expired.", retry: false }, 403);
    if (!(await limit("pg-poll", me, POLL_LIMITS))) return json({ status: "unreachable" }, 429);

    // already saved (a page asking again after it finished): from the Library, not the Space
    try {
      const item = await savedItem(job);
      if (item) return json({ status: "done", item });
    } catch {
      return json({ status: "unreachable" });
    }
    // each hand-over of a finished job carries the whole picture or video
    const ttl = twoK ? ODYSSEY_UPSCALE.jobTtlMs : ODYSSEY_PRO.jobTtlMs;
    if ((await hitsSoFar("pg-done", job, ttl)) >= DONE_HANDOVERS) return json({ status: "error", error: "This one has expired.", retry: false }, 403);

    if (twoK) {
      const out = await upscaleOutcome(job, req.signal);
      // the upscale runs on the full GPU, so its time counts twice
      if (out.status === "done" || out.status === "error") await settle(job, null, 2);
      if (out.status === "done") await limit("pg-done", job, [{ windowMs: ttl, max: DONE_HANDOVERS }]);
      if (out.status !== "done") {
        if (out.status === "error") return json({ status: "error", error: out.error, retry: out.retry });
        return json(out.status === "unreachable" ? { status: "unreachable" } : { status: out.status, kind: "video" });
      }
      const clip = await fetchUpscaled(out.path, req.signal);
      if (!clip) return json({ status: "error", error: "It's made, but it couldn't be fetched. Try again.", retry: true });
      const saved = await save2K(me, job, clip, { prompt: from!.prompt, width: out.width, height: out.height, seconds: out.seconds || Number(from!.seconds) || 0 });
      return savedReply(saved);
    }

    const out = await proStatus(job, req.signal);
    switch (out.status) {
      case "waiting":
        return json({ status: "waiting" });
      case "planning":
        return json({ status: "making" });
      case "drawing":
      case "checking":
      case "fixing":
        return json({ status: "making", kind: out.kind });
      case "filming":
        return json({ status: "filming", kind: "video" });
      case "unreachable":
        return json({ status: "unreachable" });
      case "error":
        await settle(job, null);
        return json({ status: "error", error: out.error, retry: out.retry });
      case "done":
        await Promise.all([
          settle(job, out.made.gpuSeconds, out.made.kind === "video" ? 2 : 1),
          limit("pg-done", job, [{ windowMs: ttl, max: DONE_HANDOVERS }]),
        ]);
        return savedReply(await saveMade(me, job, out.made, req.signal));
    }
  }

  return json({ error: "Bad request." }, 400);
}

/** Why something couldn't start for lack of the person's own GPU time today. */
async function shareRefused(why: "used" | "error", me: string, what: "image" | "video" | "2k") {
  if (why === "error") return oops("Couldn't check your GPU time for today. Try again in a minute.");
  const [left, back] = await Promise.all([shareLeft(me, false), backIn()]);
  const minutes = Math.round(SHARE_SECONDS / 60);
  if (what === "video" && left !== null && left >= COST.proImage)
    return oops(`There's only enough of your GPU time left today for a picture. Switch to Image, or come back ${back}.`, false);
  return oops(`You've used your ${minutes} min of GPU time for today. It's back ${back}.`, false);
}

function savedReply(saved: Awaited<ReturnType<typeof saveMade>>) {
  if ("item" in saved) return json({ status: "done", item: saved.item });
  return json({
    status: "error",
    error: saved.error === "full" ? "It's made, but your Library is full, so it couldn't be saved." : "It's made, but it couldn't be saved. Try again.",
    retry: saved.error !== "full",
  });
}
