// Makes one thing in the Playground: asks app/playground/make to start an Odyssey Pro job (or to redraw
// one of your videos at 2K), then checks on it every few seconds until it's done and saved to the
// Library. If Odyssey Pro has gone to sleep, it waits for it to wake up and then starts. Each step
// reports through `update`.

import type { LibraryItem } from "@/lib/server/library";
import type { Megapixels } from "@/lib/picture-size";
import type { Aspect, Kind } from "./composer";
import type { Reference } from "./references";

export type Stage = "starting" | "waking" | "waiting" | "making" | "filming" | "upscaling";

export type MakeState =
  | { phase: "making"; stage: Stage; madeKind?: "image" | "video" }
  | { phase: "done"; item: LibraryItem }
  | { phase: "error"; error: string; retry: boolean };

/** One thing being made (or made), as Create shows it. `from` is the video a 2K redraw starts from,
 *  `picture` the picture a video starts from, `references` the pictures it's based on, and `project` the
 *  project it's made in. */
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
/** checks in a row that can fail (the Space waking up, say) before giving up */
const MAX_MISSED_CHECKS = 6;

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

export async function run(start: Start, update: Update) {
  try {
    let queued = await post(start);
    const asked = Date.now();
    while (queued.waking === true) {
      if (Date.now() - asked > WAKE_GIVE_UP_MS)
        return update({ phase: "error", error: "Odyssey Pro is taking a long time to wake up. Try again in a few minutes.", retry: true });
      update({ phase: "making", stage: "waking" });
      await sleep(typeof queued.wait === "number" ? queued.wait * 1000 : CHECK_MS.waking);
      queued = await post(start);
    }
    if (typeof queued.job !== "string") return update(failed(queued, "It couldn't be started. Try again."));
    // a 2K redraw hands back what it was asked for, and anything in a project hands back which one, signed,
    // to send with each check
    const echo = queued.echo && typeof queued.echo === "object" ? (queued.echo as Record<string, unknown>) : {};

    const started = Date.now();
    let stage: Stage = "waiting";
    let missed = 0;
    update({ phase: "making", stage });
    while (Date.now() - started < GIVE_UP_MS[start.action]) {
      await sleep(CHECK_MS[stage]);
      const out = await post({ action: "poll", job: queued.job, ticket: queued.ticket, ...echo });
      if (out.status === "done") return update({ phase: "done", item: out.item as LibraryItem });
      if (out.status === "error") return update(failed(out, "It couldn't be made just now."));
      if (!STAGES.includes(out.status as Stage)) {
        // the check itself failed: the job may well still be running
        if (++missed >= MAX_MISSED_CHECKS) return update({ phase: "error", error: "Lost track of it. Try again in a minute.", retry: true });
        continue;
      }
      missed = 0;
      stage = out.status as Stage;
      update({ phase: "making", stage, ...((out.kind === "image" || out.kind === "video") && { madeKind: out.kind }) });
    }
    update({ phase: "error", error: "It's taking much longer than usual. Try again later.", retry: true });
  } catch {
    update({ phase: "error", error: "Couldn't reach the site. Check your connection and try again.", retry: true });
  }
}
