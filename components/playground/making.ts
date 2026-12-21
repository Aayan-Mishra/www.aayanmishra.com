// Makes one thing in the Playground: asks app/playground/make to start an Odyssey Pro job (or to redraw
// one of your videos at 2K), then checks on it every few seconds until it's done and saved to the
// Library. If Odyssey Pro has gone to sleep, it waits for it to wake up and then starts. Something whose
// page was closed or reloaded is picked up again from where it's up to (`follow`, with what
// lib/server/running.ts found). Each step reports through `update`.

import type { LibraryItem } from "@/lib/server/library";
import type { Pass } from "@/lib/server/running";
import type { Megapixels } from "@/lib/picture-size";
import type { Aspect, Kind } from "./composer";
import type { Reference } from "./references";

export type Stage = "starting" | "waking" | "waiting" | "making" | "filming" | "upscaling";

export type MakeState =
  | { phase: "making"; stage: Stage; madeKind?: "image" | "video" }
  | { phase: "done"; item: LibraryItem }
  /** with `job`, it may still be going: trying again checks on it, rather than making it again */
  | { phase: "error"; error: string; retry: boolean; job?: Job };

/** Something that has started: what to check on it with, and when it started. */
export type Job = Pass & { started: number; twoK: boolean };

/** One thing being made (or made), as Create shows it. `from` is the video a 2K redraw starts from,
 *  `picture` the picture a video starts from, `references` the pictures it's based on, and `project` the
 *  project it's made in. `resumed` is set on one that was picked up again, and `once` on one that can't be
 *  made again from here, as the pictures it was based on are gone from this page. */
export type Make = {
  key: string;
  prompt: string;
  kind: Kind;
  aspect: Aspect;
  megapixels?: Megapixels;
  started: number;
  from?: string;
  picture?: LibraryItem;
  references?: Reference[];
  project?: string;
  resumed?: boolean;
  once?: boolean;
} & MakeState;

/** What to start: something new (in a project, or a video from a picture, by their ids, or based on some
 *  references), or a 2K redraw of one of your videos. */
export type Start =
  | { action: "make"; prompt: string; kind: Kind; aspect: Aspect; megapixels: Megapixels; project?: string; picture?: string; references?: Reference[] }
  | { action: "2k"; id: string };

type Update = (state: MakeState) => void;

/** filming and redrawing take minutes, so they're checked less often */
const CHECK_MS: Record<Stage, number> = { starting: 2500, waking: 10_000, waiting: 2500, making: 3000, filming: 5000, upscaling: 10_000 };
/** Odyssey Pro keeps a job for 30 minutes and a video should take well under this; a 2K redraw books
 *  up to 15 minutes of GPU and may wait for one first */
const GIVE_UP_MS = { make: 15 * 60_000, "2k": 45 * 60_000 };
/** checks in a row that can fail (the Wi-Fi dropping, say) before giving up */
const MAX_MISSED_CHECKS = 12;

/** waking up usually takes a minute or two */
const WAKE_GIVE_UP_MS = 8 * 60_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function post({ references, ...body }: Record<string, unknown> & { references?: Reference[] }): Promise<Record<string, unknown>> {
  const files = (references ?? []).flatMap((r) => ("file" in r ? [r.file] : []));
  const text = JSON.stringify({ ...body, ...(references?.length && { references: references.map((r) => ("item" in r ? r.item : "kept" in r ? `kept:${r.kept}` : "upload")) }) });
  let form: FormData | null = null;
  if (files.length) {
    // pictures from the device go beside the request, in order (lib/server/references.ts)
    form = new FormData();
    form.append("body", text);
    for (const f of files) form.append("reference", f, "reference.jpg");
  }
  const res = await fetch("/playground/make", { method: "POST", ...(form ? { body: form } : { headers: { "content-type": "application/json" }, body: text }) });
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return { error: res.status === 401 ? "Sign in to the Playground again." : "Something went wrong. Try again.", retry: res.status !== 401 };
  }
}

const failed = (out: Record<string, unknown>, fallback: string) => ({
  phase: "error" as const,
  error: typeof out.error === "string" && out.error ? out.error : fallback,
  retry: out.retry !== false,
});

const STAGES: Stage[] = ["waiting", "making", "filming", "upscaling"];

/** Starts something, then checks on it until it's done. */
export async function run(start: Start, update: Update) {
  let queued: Record<string, unknown>;
  try {
    queued = await post(start);
    const asked = Date.now();
    while (queued.waking === true) {
      if (Date.now() - asked > WAKE_GIVE_UP_MS)
        return update({ phase: "error", error: "Odyssey Pro is taking a long time to wake up. Try again in a few minutes.", retry: true });
      update({ phase: "making", stage: "waking" });
      await sleep(typeof queued.wait === "number" ? queued.wait * 1000 : CHECK_MS.waking);
      queued = await post(start);
    }
  } catch {
    return update({ phase: "error", error: "Couldn't reach the site. Check your connection and try again.", retry: true });
  }
  if (typeof queued.job !== "string") return update(failed(queued, "It couldn't be started. Try again."));
  await follow({ ...(queued as Pass), started: Date.now(), twoK: start.action === "2k" }, update);
}

/** The jobs being checked on in this tab, each by one loop: picking one up again takes over from the last. */
const following = new Map<string, symbol>();

/** Checks on something that has started until it's done, straight away if it's being picked up again.
 *  However long it has been (a laptop that slept, say), it's checked once more before giving up, and what
 *  it's still making can then be checked on again rather than made again. */
export async function follow(job: Job, update: Update, again = false) {
  const me = Symbol(job.job);
  following.set(job.job, me);
  const giveUpAt = job.started + GIVE_UP_MS[job.twoK ? "2k" : "make"];
  let stage: Stage = "waiting";
  let missed = 0;
  let wait = again ? 0 : CHECK_MS[stage];
  update({ phase: "making", stage });
  for (;;) {
    await sleep(wait);
    if (following.get(job.job) !== me) return;
    // a check that can't get through is only a missed one: it's still being made
    const out = await post({ action: "poll", job: job.job, ticket: job.ticket, ...job.echo }).catch((): Record<string, unknown> => ({}));
    if (following.get(job.job) !== me) return;
    const end = (state: MakeState) => {
      following.delete(job.job);
      update(state);
    };
    if (out.status === "done") return end({ phase: "done", item: out.item as LibraryItem });
    if (out.status === "error") return end(failed(out, "It couldn't be made just now."));
    if (STAGES.includes(out.status as Stage)) {
      missed = 0;
      stage = out.status as Stage;
      // after this long, one that's still waiting was lost (Odyssey Pro restarted, say)
      if (Date.now() > giveUpAt)
        return end({ phase: "error", error: "It's taking much longer than usual. Try again later.", retry: true, ...(stage !== "waiting" && { job }) });
      update({ phase: "making", stage, ...((out.kind === "image" || out.kind === "video") && { madeKind: out.kind }) });
    } else if (++missed >= MAX_MISSED_CHECKS) {
      return end({ phase: "error", error: "Lost touch with it. It may well still be going, so check again in a moment.", retry: true, job });
    }
    wait = CHECK_MS[stage];
  }
}
