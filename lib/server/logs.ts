// What the admins' Logs page shows (app/playground/admin/logs): everyone who has signed in, each day's
// numbers, and the log itself (lib/server/events.ts), with what each thing made looks like and how the
// person who made it said it came out (./ratings.ts). Read as the signed-in admin: the database gives anyone
// else nothing (supabase/migrations/…_playground_logs.sql).

import type { EventKind, EventWhat } from "./events";
import { fileName, type FileType } from "./library";
import type { Rating } from "@/lib/playground-ratings";
import type { Icon } from "@/lib/profile-icons";
import { everyonesIcons } from "./icons";
import type { Status } from "./playground-access";
import { ratedJobs, ratingsOf } from "./ratings";
import { supabase } from "./supabase";

export type LogPerson = {
  id: string;
  email: string | null;
  name: string | null;
  /** "new": signed in, but hasn't joined the waitlist */
  status: Status | "new";
  isAdmin: boolean;
  icon: Icon;
  provider: string | null;
  signedUpAt: string;
  lastSignInAt: string | null;
  joinedAt: string | null;
  decidedAt: string | null;
  /** what's in their Library now */
  items: number;
  bytes: number;
  /** GPU time they've used since the GPU day began */
  gpuSeconds: number;
  /** from the log (90 days): things made, things that didn't work, and when they last did anything */
  made: number;
  failed: number;
  lastActiveAt: string | null;
};

export type LogDay = { day: string; started: number; images: number; videos: number; upscaled: number; failed: number; refused: number; people: number };

export type LogEntry = {
  id: number;
  at: string;
  person: string;
  kind: EventKind;
  what: EventWhat | null;
  job: string | null;
  /** what was asked for: on the row itself, or from when its job started */
  prompt: string | null;
  detail: Record<string, unknown>;
  /** when its job started, for how long it took */
  startedAt: string | null;
  /** what it made, while it's still in their Library */
  item: { src: string; kind: "image" | "video"; width: number; height: number } | null;
  /** how they said what it made came out, if they did */
  rating: Rating | null;
};

/** What the log can be narrowed to: one kind of line, or what was made that got a thumbs up or down. */
export type LogKind = EventKind | "liked" | "disliked";
export const LOG_KINDS = ["made", "liked", "disliked", "failed", "refused", "started", "deleted"] as const satisfies readonly LogKind[];
export const PAGE_SIZE = 60;

export async function logPeople(since: string): Promise<LogPerson[]> {
  const db = await supabase();
  const [{ data, error }, icon] = await Promise.all([db.rpc("playground_admin_people", { since }), everyonesIcons()]);
  if (error) throw error;
  return (data as Record<string, unknown>[]).map((r) => ({
    id: r.user_id as string,
    email: (r.email as string) ?? null,
    name: (r.name as string) ?? null,
    status: r.status as LogPerson["status"],
    isAdmin: r.is_admin === true,
    icon: icon(r.user_id as string),
    provider: (r.provider as string) ?? null,
    signedUpAt: r.signed_up_at as string,
    lastSignInAt: (r.last_sign_in_at as string) ?? null,
    joinedAt: (r.joined_at as string) ?? null,
    decidedAt: (r.decided_at as string) ?? null,
    items: Number(r.items) || 0,
    bytes: Number(r.bytes) || 0,
    gpuSeconds: Number(r.gpu_seconds) || 0,
    made: Number(r.made) || 0,
    failed: Number(r.failed) || 0,
    lastActiveAt: (r.last_active_at as string) ?? null,
  }));
}

/** The last `days` days, oldest first (Sydney time). */
export async function logDays(days = 14): Promise<LogDay[]> {
  const db = await supabase();
  const { data, error } = await db.rpc("playground_admin_days", { days });
  if (error) throw error;
  return (data as LogDay[]).map((d) => ({ ...d, day: String(d.day).slice(0, 10) }));
}

type Row = { id: number; at: string; user_id: string; kind: EventKind; what: EventWhat | null; job: string | null; prompt: string | null; detail: Record<string, unknown> };

/** The log's lines for logEntries, and where the next lot starts if there are more. */
async function logRows({ kind, person, before }: { kind?: LogKind; person?: string; before?: string }): Promise<{ page: Row[]; next: string | null }> {
  const db = await supabase();
  let q = db.from("playground_events").select("id, at, user_id, kind, what, job, prompt, detail").order("at", { ascending: false }).order("id", { ascending: false });
  if (kind === "liked" || kind === "disliked") {
    // in the order they were rated
    const { jobs, next } = await ratedJobs({ good: kind === "liked", person, before }, PAGE_SIZE);
    if (!jobs.length) return { page: [], next };
    const { data, error } = await q.eq("kind", "made").in("job", jobs);
    if (error) throw error;
    return { page: (data as Row[]).sort((a, b) => jobs.indexOf(a.job!) - jobs.indexOf(b.job!)), next };
  }
  if (kind) q = q.eq("kind", kind);
  if (person) q = q.eq("user_id", person);
  if (before) q = q.lt("at", before);
  const { data, error } = await q.limit(PAGE_SIZE + 1);
  if (error) throw error;
  const rows = data as Row[];
  const page = rows.slice(0, PAGE_SIZE);
  return { page, next: rows.length > PAGE_SIZE ? page.at(-1)!.at : null };
}

/** The log, newest first (or most recently rated first): `PAGE_SIZE` rows from before `before`, of one kind
 *  or person if asked, and where the next lot starts if there are more. */
export async function logEntries(f: { kind?: LogKind; person?: string; before?: string }): Promise<{ entries: LogEntry[]; next: string | null }> {
  const db = await supabase();
  const { page, next } = await logRows(f);

  // when each job started and what was asked for, and what it made, if it's still there
  const jobs = [...new Set(page.map((r) => r.job).filter((j): j is string => !!j))];
  const [starts, items, ratings] = jobs.length
    ? await Promise.all([
        db.from("playground_events").select("job, at, prompt, what").eq("kind", "started").in("job", jobs),
        db.rpc("playground_admin_items", { jobs }),
        ratingsOf(page.flatMap((r) => (r.kind === "made" && r.job ? [r.job] : []))),
      ])
    : [{ data: [], error: null }, { data: [], error: null }, new Map<string, Rating>()];
  if (starts.error) throw starts.error;
  if (items.error) throw items.error;
  const startOf = new Map((starts.data as { job: string; at: string; prompt: string | null; what: EventWhat | null }[]).map((s) => [s.job, s]));
  const itemOf = new Map(
    (items.data as { user_id: string; job: string; kind: "image" | "video"; type: FileType; width: number; height: number }[]).map((i) => [
      i.job,
      { src: `/playground/admin/file/${i.user_id}/${fileName(i.job, i.type)}`, kind: i.kind, width: i.width, height: i.height },
    ]),
  );

  return {
    next,
    entries: page.map((r) => {
      const start = r.job ? startOf.get(r.job) : undefined;
      return {
        id: r.id,
        at: r.at,
        person: r.user_id,
        kind: r.kind,
        what: r.what ?? start?.what ?? null,
        job: r.job,
        prompt: r.prompt ?? start?.prompt ?? null,
        detail: r.detail ?? {},
        startedAt: r.kind === "started" ? null : (start?.at ?? null),
        item: r.kind === "made" && r.job ? (itemOf.get(r.job) ?? null) : null,
        rating: r.kind === "made" && r.job ? (ratings.get(r.job) ?? null) : null,
      };
    }),
  };
}
