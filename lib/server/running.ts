// What's being made for someone in the Playground right now. A page checks on a job every few seconds with a
// pass (its id, and a signed ticket only the person who started it can use), and what it made is saved when a
// check finds it done (app/playground/make). If the page is closed, reloaded or loses its connection first,
// unfinished() finds the job again in the Playground's log (./events.ts) the next time they open the
// Playground, on any device, and gives it a new pass to carry on checking. Odyssey Pro keeps what it made for 30
// minutes, so that's how long there is to come back.

import { ODYSSEY_PRO, ODYSSEY_UPSCALE } from "@/lib/ai-config";
import type { EventKind, EventWhat } from "./events";
import type { LibraryItem } from "./library";
import { serverClient } from "./supabase";
import { sign } from "./tickets";

/** What a page checks on a job with. `echo` is signed too, and sent back with each check. */
export type Pass = { job: string; ticket: string; echo?: { project?: string; prompt?: string; seconds?: string } };

/** For something `person` started, in one of their projects or none. */
export const passFor = (job: string, person: string, project?: string | null): Pass => ({
  job,
  ticket: sign("playground-poll", [job, person, ...(project ? [project] : [])], ODYSSEY_PRO.jobTtlMs),
  ...(project && { echo: { project } }),
});

/** For a 2K redraw `person` started: it's saved with what was asked for, how long it is and the project the
 *  video is in. */
export const passFor2K = (job: string, person: string, video: { prompt: string; seconds: number }, project?: string | null): Pass => {
  const echo = { prompt: video.prompt, seconds: String(video.seconds), ...(project && { project }) };
  return { job, ticket: sign("playground-2k", [job, person, echo.prompt, echo.seconds, ...(project ? [project] : [])], ODYSSEY_UPSCALE.jobTtlMs), echo };
};

/** Something still being made (or made, but not saved yet), as it was asked for. */
export type Unfinished = Pass & {
  /** when it started, in milliseconds */
  started: number;
  what: EventWhat;
  prompt: string;
  aspect?: string;
  megapixels?: number;
  project?: string;
  /** the picture a video starts from, or the video a 2K redraw starts from */
  from?: string;
  /** how many reference pictures it was based on */
  references: number;
};

const text = (v: unknown) => (typeof v === "string" ? v : undefined);
const number = (v: unknown) => (typeof v === "number" ? v : undefined);

type Row = { job: string | null; kind: EventKind; what: EventWhat | null; prompt: string | null; detail: Record<string, unknown>; at: string };

/** The log's lines about what `person` has started lately, and how it went, newest first. Null if they can't
 *  be read, or the log isn't set up: then nothing can be picked up again. */
export async function lately(person: string): Promise<Row[] | null> {
  const db = serverClient();
  if (!db) return null;
  const { data, error } = await db
    .from("playground_events")
    .select("job, kind, what, prompt, detail, at")
    .eq("user_id", person)
    .in("kind", ["started", "made", "failed"])
    .gte("at", new Date(Date.now() - Math.max(ODYSSEY_PRO.jobTtlMs, ODYSSEY_UPSCALE.jobTtlMs)).toISOString())
    .order("at", { ascending: false })
    .limit(200);
  if (error) {
    console.error("[running]", error.message);
    return null;
  }
  return data as Row[];
}

/** What `person` started that hasn't been saved and hasn't failed, from their lines in the log (`lately`) and
 *  what's in their Library, newest first. */
export function unfinished(person: string, rows: Row[], items: LibraryItem[]): Unfinished[] {
  const now = Date.now();
  const over = new Set(rows.filter((r) => r.kind !== "started").map((r) => r.job));
  return rows.flatMap((r) => {
    const { job, what, detail } = r;
    const started = Date.parse(r.at);
    if (r.kind !== "started" || !job || !what || over.has(job)) return [];
    if (now - started > (what === "2k" ? ODYSSEY_UPSCALE : ODYSSEY_PRO).jobTtlMs) return [];
    // saved a moment ago, and not in the log yet
    if (items.some((i) => i.src.includes(job))) return [];
    const prompt = r.prompt ?? "";
    const from = text(detail.item) ?? text(detail.from);
    const video = what === "2k" ? items.find((i) => i.id === from) : undefined;
    const project = what === "2k" ? video?.project : text(detail.projectId);
    return [
      {
        ...(what === "2k" ? passFor2K(job, person, { prompt, seconds: video?.seconds ?? 0 }, project) : passFor(job, person, project)),
        started,
        what,
        prompt,
        aspect: text(detail.aspect),
        megapixels: number(detail.megapixels),
        project,
        from,
        references: number(detail.references) ?? 0,
      },
    ];
  });
}
