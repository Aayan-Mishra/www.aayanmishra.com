// POST /playground/make: makes something with Odyssey Pro for someone let in to the Playground, and saves
// it to their Library (lib/server/library.ts). Each request is one step, inside Vercel Hobby's 60 seconds:
//   { action: "make", prompt, kind, aspect, megapixels, project, picture, references }  queues the job (a
//                                             picture at 4, 8 or 16 MP; 16 if not given), in one of their
//                                             projects, and as a video starting from one of their pictures
//                                             or based on up to four reference pictures, if those are given
//                                             (pictures from their device come as a form with this in it:
//                                             lib/server/references.ts). The pictures of the project's
//                                             characters that the prompt names count towards the four
//                                                                  -> { job, ticket } | { error, retry }
//                                             or, while Odyssey Pro is asleep or starting up, wakes it
//                                             and counts nothing: ask again -> { waking: true, wait }
//   { action: "2k", id }                      redraws one of their videos at 2560×1440 (when 2K is on)
//                                                                  -> { job, ticket } | { error, retry }
//   { action: "poll", job, ticket }           where that job is    -> { status }, and when it's done,
//                                             saves it             -> { status: "done", item }
// Unlike Bloom's cards (app/api/odyssey), people write their own prompts here, so what lets them in is being
// signed in, let in, and having accepted the policies (lib/playground-policies.ts). The ticket ties a job to
// the person who started it. Each person also has a daily share of the GPU time (lib/server/gpu-share.ts):
// starting something books it, and a finished job gives back what it didn't use. Admins have no share: what
// they make comes out of admin time first, then the time everyone shares
// (lib/server/gpu-budget.ts). Every limit here is per account and shared by all the server's instances
// (lib/server/rate-limit.ts), and a job that's already in someone's Library is answered from there, never
// fetched again. What's started, made, failed or refused goes in the admins' log (lib/server/events.ts).

import { backIn, COST, started, visitorsMay } from "@/lib/server/gpu-budget";
import { logEvent, type EventWhat, type Refusal } from "@/lib/server/events";
import { DONE_HANDOVERS, POLL_LIMITS, PRO_LIMITS } from "@/lib/server/guard";
import { hitsSoFar, limit } from "@/lib/server/rate-limit";
import { attach, book, SHARE_SECONDS, settle, shareLeft, unbook } from "@/lib/server/gpu-share";
import { LIBRARY_LIMIT_BYTES, libraryUsed, myPicture, myVideo, save2K, savedItem, saveMade, type LibraryItem } from "@/lib/server/library";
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
import { myProject, myReference, place, projectOf } from "@/lib/server/projects";
import { isForm, readForm, wantedReferences } from "@/lib/server/references";
import { sameOrigin } from "@/lib/server/request";
import { spaceState } from "@/lib/server/space-state";
import { storageReady } from "@/lib/server/storage";
import { sign, verify } from "@/lib/server/tickets";
import { ODYSSEY_PRO, ODYSSEY_UPSCALE } from "@/lib/ai-config";
import { DEFAULT_MP, isMegapixels } from "@/lib/picture-size";
import { castIn, MAX_PROMPT, saysSomething } from "@/lib/playground-projects";
import { MAX_REFERENCES, sizeWith } from "@/lib/playground-references";

export const maxDuration = 60;

const MAX_BODY_CHARS = 8_000;
/** leave room for at least one more video (or 2K video) before saying the Library is full */
const ROOM_NEEDED = 25 * 1024 * 1024;
const ROOM_NEEDED_2K = 50 * 1024 * 1024;
/** seconds until the page should ask again while Odyssey Pro wakes up; longer once a try has been counted,
 *  so the next one isn't refused for coming too soon (PRO_LIMITS) */
const WAKING_WAIT = 10;
const WAKING_WAIT_COUNTED = Math.ceil(PRO_LIMITS[0].windowMs / 1000) + 2;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const uuid = (v: unknown) => (typeof v === "string" && UUID.test(v) ? v : null);

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const oops = (error: string, retry = true, status = 200, extra?: Record<string, unknown>) => json({ error, retry, ...extra }, status);

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "Not allowed." }, 403);
  // pictures are only read from someone who's signed in and let in
  const early = isForm(req) ? await getAccess() : null;
  if (early && early.state !== "in") return oops("Sign in to the Playground again.", false, 401);
  const form = early ? await readForm(req) : null;
  if (early && !form) return oops("Those pictures couldn't be sent. Use fewer, or smaller ones.", false, 413);
  const text = form ? form.text : await req.text();
  if (text.length > MAX_BODY_CHARS) return json({ error: "Too large." }, 413);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(text);
    if (!body || typeof body !== "object") throw new Error();
  } catch {
    return json({ error: "Bad request." }, 400);
  }

  const access = early ?? (await getAccess());
  if (access.state !== "in") return oops("Sign in to the Playground again.", false, 401);
  const me = access.userId;
  const isAdmin = access.viewer.isAdmin;
  // nothing new starts until they've accepted the policies; what's already running can finish
  if (!access.agreed && body.action !== "poll") return oops("Accept the Privacy Policy, Terms and Testing Policy first.", false, 403);

  if (body.action === "make") {
    if (!proReady()) return oops("Odyssey Pro isn't connected right now.", false);
    if (!storageReady()) return oops("The Library isn't set up yet, so nothing can be saved.", false);

    // a video starts from one of their own pictures; which one, and which project, are only ever ids, looked
    // up as the person signed in
    const pictureId = uuid(body.picture);
    if (body.picture && !pictureId) return oops("Bad request.", false, 400);
    // what's made can be based on pictures from their device, their Library or their projects, but not when
    // it's a video that already has its opening frame
    const listed = await wantedReferences(body.references, form?.files ?? []);
    if ("error" in listed) return oops(listed.error, false, 400);
    if (pictureId && listed.wanted.length) return oops("A video that starts from a picture can't use reference pictures too.", false, 400);
    const kind = pictureId ? "video" : body.kind === "image" || body.kind === "video" ? body.kind : "either";
    if (typeof body.prompt === "string" && body.prompt.trim().length > MAX_PROMPT) return oops(`Keep it under ${MAX_PROMPT} characters.`, false, 400);
    const request = imageRequest({ prompt: body.prompt, kind, aspect: body.aspect }, MAX_PROMPT);
    if (!request.prompt) return oops(pictureId ? "Describe what happens in the video first." : "Describe what to make first.", false, 400);
    const what = request.kind as EventWhat;
    let project: Awaited<ReturnType<typeof myProject>> = null;
    if (body.project) {
      const id = uuid(body.project);
      try {
        project = id ? await myProject(id) : null;
      } catch (e) {
        console.error("[make] project:", (e as { message?: string })?.message ?? e);
        return oops("Couldn't open that project. Try again in a minute.");
      }
      if (!project) return oops("That project couldn't be found. Pick another one, or none.", false, 404);
    }
    // the characters it names whose pictures go with it, after the references (the prompt bar shows who)
    const cast = project && !pictureId ? castIn(request.prompt, project.characters) : [];
    if (listed.wanted.length + cast.length > MAX_REFERENCES)
      return oops(`That's ${listed.wanted.length + cast.length} pictures, counting your characters'. Use up to ${MAX_REFERENCES}: take one off, or name fewer characters.`, false, 400);
    const wanted = [
      ...listed.wanted,
      ...cast.map((c) => {
        const { id, item } = project!.pictures.find((p) => p.id === c.picture)!;
        return item ? { item } : { kept: id };
      }),
    ];
    const refused = (why: Refusal) => logEvent(me, "refused", { what, prompt: request.prompt, detail: { why } });

    try {
      if ((await libraryUsed()) > LIBRARY_LIMIT_BYTES - ROOM_NEEDED) {
        refused("library-full");
        return oops("Your Library is full. Delete a few things to make room.", false);
      }
    } catch {
      refused("check-failed");
      return oops("Couldn't check your Library. Try again in a minute.");
    }

    const cost = request.kind === "image" ? COST.proImage : COST.proVideo;
    if (!(await visitorsMay(cost, { admin: isAdmin }))) {
      refused("gpu-out");
      const back = await backIn();
      return oops(`Odyssey Pro has used today's GPU time. It's back ${back}.`, false, 200, { resting: back });
    }
    // asleep or starting up: wait for it before anything is counted or booked
    const space = await spaceState(process.env.ODYSSEY_PRO_SPACE_URL);
    if (space === "waking") return json({ waking: true, wait: WAKING_WAIT });
    if (space === "down") {
      logEvent(me, "failed", { what, prompt: request.prompt, detail: { error: "Odyssey Pro's Space isn't running.", when: "starting" } });
      return oops("Odyssey Pro isn't running right now. Try again later.");
    }
    if (!(await limit("pg-make", me, PRO_LIMITS))) {
      refused("too-many");
      return oops("You've made a few in the last few minutes. Try again in a little while.", true, 429);
    }
    const picture = pictureId ? await myPicture(me, pictureId) : null;
    if (pictureId && !picture) return oops("That picture couldn't be found in your Library.", false, 404);
    const references = (
      await Promise.all(
        wanted.map(async (r, i) => {
          if ("bytes" in r) return { bytes: r.bytes, type: "image/jpeg", name: `reference-${i + 1}.jpg`, made: false };
          if ("kept" in r) {
            const kept = await myReference(me, r.kept);
            return kept && { ...kept, name: `reference-${i + 1}.jpg`, made: false };
          }
          const mine = await myPicture(me, r.item);
          return mine && { ...mine, made: true };
        }),
      )
    ).filter((r) => r !== null);
    if (references.length < wanted.length) return oops(cast.length ? "A reference picture, or a character's, couldn't be opened. Try again, or change it." : "One of those reference pictures is gone. Take it off and try again.", false, 404);
    const booked = await book(me, isAdmin, cost);
    if (!booked.ok) {
      refused(booked.why === "used" ? "share-used" : "check-failed");
      return shareRefused(booked.why, me, request.kind === "image" ? "image" : "video");
    }

    // a picture's size; a video keeps its own. The GPU time booked is a 16 MP picture's, the most it can be,
    // and is settled to what it really used once it's done.
    const megapixels = sizeWith(references.length, request.kind !== "video" && isMegapixels(body.megapixels) ? body.megapixels : DEFAULT_MP);
    const job = await startPro(request, req.signal, megapixels, {
      ...(project && saysSomething(project) && {
        project: {
          ...project,
          characters: project.characters.map((c) => {
            const at = cast.indexOf(c);
            return { name: c.name, description: c.description, ...(at >= 0 && { picture: listed.wanted.length + at + 1 }) };
          }),
        },
      }),
      ...(picture && { picture }),
      references,
    });
    if (!("job" in job)) {
      await unbook(booked.id);
      // it may have gone to sleep since it was last asked
      if ((await spaceState(process.env.ODYSSEY_PRO_SPACE_URL, true)) === "waking") return json({ waking: true, wait: WAKING_WAIT_COUNTED });
      logEvent(me, "failed", { what, prompt: request.prompt, detail: { error: job.error, when: "starting" } });
      return oops(job.error, job.retry);
    }
    await attach(booked.id, job.job);
    if (!booked.id) started(cost); // an admin's that couldn't be booked
    logEvent(me, "started", { what, job: job.job, prompt: request.prompt, detail: { ...(!picture && { aspect: request.aspect ?? "auto" }), ...(request.kind !== "video" && { megapixels }), ...(project && { project: project.name }), ...(pictureId && { from: pictureId }), ...(references.length && { references: references.length }) } });
    // the project it goes in once it's made, signed and sent back with each check
    return json({
      job: job.job,
      ticket: sign("playground-poll", [job.job, me, ...(project ? [project.id] : [])], ODYSSEY_PRO.jobTtlMs),
      ...(project && { echo: { project: project.id } }),
    });
  }

  if (body.action === "2k") {
    if (!qualityReady()) return oops("2K isn't switched on yet.", false);
    if (!storageReady()) return oops("The Library isn't set up yet, so nothing can be saved.", false);
    const id = uuid(body.id);
    if (!id) return oops("Bad request.", false, 400);
    const refused = (why: Refusal, prompt?: string) => logEvent(me, "refused", { what: "2k", prompt, detail: { why, item: id } });

    try {
      if ((await libraryUsed()) > LIBRARY_LIMIT_BYTES - ROOM_NEEDED_2K) {
        refused("library-full");
        return oops("Your Library is too full for a 2K video. Delete a few things to make room.", false);
      }
    } catch {
      refused("check-failed");
      return oops("Couldn't check your Library. Try again in a minute.");
    }
    if (!(await visitorsMay(COST.upscale, { admin: isAdmin }))) {
      refused("gpu-out");
      const back = await backIn();
      return oops(`There isn't enough GPU time left today for 2K. It's back ${back}.`, false, 200, { resting: back });
    }
    if (!isAdmin && COST.upscale > SHARE_SECONDS) {
      refused("too-big-for-share");
      return oops(`2K uses about ${Math.ceil(COST.upscale / 60)} min of GPU time, more than your share of ${Math.round(SHARE_SECONDS / 60)} min a day.`, false);
    }
    if (!(await limit("pg-make", me, PRO_LIMITS))) {
      refused("too-many");
      return oops("You've made a few in the last few minutes. Try again in a little while.", true, 429);
    }

    const video = await myVideo(me, id);
    if (!video) return oops("That video couldn't be found in your Library.", false, 404);
    if (video.width >= 2560) return oops("That one's already 2K.", false);
    const booked = await book(me, isAdmin, COST.upscale);
    if (!booked.ok) {
      refused(booked.why === "used" ? "share-used" : "check-failed", video.prompt);
      return shareRefused(booked.why, me, "2k");
    }
    const job = await startUpscaleOf(video.bytes, video.prompt, req.signal);
    if (!("job" in job)) {
      await unbook(booked.id);
      logEvent(me, "failed", { what: "2k", prompt: video.prompt, detail: { error: job.error, when: "starting", item: id } });
      return oops(job.error, job.retry);
    }
    await attach(booked.id, job.job);
    if (!booked.id) started(COST.upscale);
    logEvent(me, "started", { what: "2k", job: job.job, prompt: video.prompt, detail: { item: id } });
    // the 2K version is saved with what was asked for, how long it is and the project the video is in
    // (signed, sent back with each check); its size comes from the Space
    const project = await projectOf(id);
    const echo = { prompt: video.prompt, seconds: String(video.seconds), ...(project && { project }) };
    return json({
      job: job.job,
      ticket: sign("playground-2k", [job.job, me, echo.prompt, echo.seconds, ...(project ? [project] : [])], ODYSSEY_UPSCALE.jobTtlMs),
      echo,
    });
  }

  if (body.action === "poll") {
    const job = typeof body.job === "string" && /^[0-9a-f]{32}$/.test(body.job) ? body.job : null;
    const from = typeof body.prompt === "string" && typeof body.seconds === "string" ? { prompt: body.prompt, seconds: body.seconds } : null;
    const project = uuid(body.project);
    const into = project ? [project] : [];
    const twoK = !!job && !!from && verify(body.ticket, "playground-2k", [job, me, from.prompt, from.seconds, ...into]);
    if (!job || (!twoK && !verify(body.ticket, "playground-poll", [job, me, ...into]))) return json({ status: "error", error: "This one has expired.", retry: false }, 403);
    if (!(await limit("pg-poll", me, POLL_LIMITS))) return json({ status: "unreachable" }, 429);

    // already saved (a page asking again after it finished): from the Library, not the Space
    try {
      const item = await savedItem(job);
      if (item) return json({ status: "done", item: await placed(item, project) });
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
        if (out.status === "error") {
          logEvent(me, "failed", { what: "2k", job, detail: { error: out.error, when: "making" } });
          return json({ status: "error", error: out.error, retry: out.retry });
        }
        return json(out.status === "unreachable" ? { status: "unreachable" } : { status: out.status, kind: "video" });
      }
      const clip = await fetchUpscaled(out.path, req.signal);
      if (!clip) {
        logEvent(me, "failed", { what: "2k", job, detail: { error: "It was made, but couldn't be fetched.", when: "saving" } });
        return json({ status: "error", error: "It's made, but it couldn't be fetched. Try again.", retry: true });
      }
      const saved = await save2K(me, job, clip, { prompt: from!.prompt, width: out.width, height: out.height, seconds: out.seconds || Number(from!.seconds) || 0 });
      return savedReply(saved, me, job, project, "2k", { width: out.width, height: out.height });
    }

    const out = await proStatus(job, req.signal);
    switch (out.status) {
      case "waiting":
        return json({ status: "waiting" });
      case "planning":
        return json({ status: "making" });
      case "drawing":
        return json({ status: "making", kind: out.kind });
      case "filming":
        return json({ status: "filming", kind: "video" });
      case "unreachable":
        return json({ status: "unreachable" });
      case "error":
        await settle(job, null);
        logEvent(me, "failed", { job, detail: { error: out.error, when: "making" } });
        return json({ status: "error", error: out.error, retry: out.retry });
      case "done":
        await Promise.all([
          settle(job, out.made.gpuSeconds, out.made.kind === "video" ? 2 : 1),
          limit("pg-done", job, [{ windowMs: ttl, max: DONE_HANDOVERS }]),
        ]);
        return savedReply(await saveMade(me, job, out.made, req.signal), me, job, project, out.made.kind, {
          width: out.made.width,
          height: out.made.height,
          // about how much of the day's GPU time it used (filming, on the full GPU, counts twice)
          gpu: out.made.gpuSeconds,
          seconds: out.made.kind === "video" ? out.made.seconds : undefined,
        });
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

/** Something just saved, put in the project it was made in, if there is one (and it hasn't been deleted). */
const placed = async (item: LibraryItem, project: string | null) => (project && (await place(item.id, project)) ? { ...item, project } : item);

/** The reply once something is made, and its line in the log: made, or made but not saved. */
async function savedReply(saved: Awaited<ReturnType<typeof saveMade>>, me: string, job: string, project: string | null, what: EventWhat, detail: Record<string, number | undefined>) {
  if ("item" in saved) {
    logEvent(me, "made", { what, job, detail: { ...detail, item: saved.item.id } });
    return json({ status: "done", item: await placed(saved.item, project) });
  }
  logEvent(me, "failed", { what, job, detail: { error: saved.error === "full" ? "Made, but their Library was full." : "Made, but it couldn't be saved.", when: "saving" } });
  return json({
    status: "error",
    error: saved.error === "full" ? "It's made, but your Library is full, so it couldn't be saved." : "It's made, but it couldn't be saved. Try again.",
    retry: saved.error !== "full",
  });
}
