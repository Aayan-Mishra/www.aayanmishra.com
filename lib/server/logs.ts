// What the admins' Logs page shows (app/playground/admin/logs): everyone who has signed in, each day's
// numbers, and the log itself (lib/server/events.ts), with what each thing made looks like. Read as the
// signed-in admin: the database gives anyone else nothing (supabase/migrations/…_playground_logs.sql).

import type { EventKind, EventWhat } from "./events";
import { fileName, type FileType } from "./library";
import type { Status } from "./playground-access";
import { supabase } from "./supabase";

export type LogPerson = {
  id: string;
  email: string | null;
  name: string | null;
  /** "new": signed in, but hasn't joined the waitlist */
  status: Status | "new";
  isAdmin: boolean;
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
};

export const LOG_KINDS = ["started", "made", "failed", "refused", "deleted"] as const satisfies readonly EventKind[];
export const PAGE_SIZE = 60;

export async function logPeople(since: string): Promise<LogPerson[]> {
  const db = await supabase();
  const { data, error } = await db.rpc("playground_admin_people", { since });
  if (error) throw error;
  return (data as Record<string, unknown>[]).map((r) => ({
    id: r.user_id as string,
    email: (r.email as string) ?? null,
    name: (r.name as string) ?? null,
    status: r.status as LogPerson["status"],
    isAdmin: r.is_admin === true,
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

/** The log, newest first: `PAGE_SIZE` rows from before `before`, of one kind or person if asked. */
export async function logEntries(f: { kind?: EventKind; person?: string; before?: string }): Promise<{ entries: LogEntry[]; more: boolean }> {
  const db = await supabase();
  let q = db.from("playground_events").select("id, at, user_id, kind, what, job, prompt, detail").order("at", { ascending: false }).order("id", { ascending: false }).limit(PAGE_SIZE + 1);
  if (f.kind) q = q.eq("kind", f.kind);
  if (f.person) q = q.eq("user_id", f.person);
  if (f.before) q = q.lt("at", f.before);
  const { data, error } = await q;
  if (error) throw error;
  const rows = (data ?? []) as { id: number; at: string; user_id: string; kind: EventKind; what: EventWhat | null; job: string | null; prompt: string | null; detail: Record<string, unknown> }[];
  const more = rows.length > PAGE_SIZE;
  const page = rows.slice(0, PAGE_SIZE);

  // when each job started and what was asked for, and what it made, if it's still there
  const jobs = [...new Set(page.map((r) => r.job).filter((j): j is string => !!j))];
  const [starts, items] = jobs.length
    ? await Promise.all([
        db.from("playground_events").select("job, at, prompt, what").eq("kind", "started").in("job", jobs),
        db.rpc("playground_admin_items", { jobs }),
      ])
    : [{ data: [], error: null }, { data: [], error: null }];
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
    more,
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
      };
    }),
  };
}
