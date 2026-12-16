// Each Odyssey Playground person's daily share of the GPU time (supabase/migrations/…_playground_gpu_share.sql).
// Everyone draws on one daily allowance (gpu-budget.ts). So that one person can't use it all, each person
// may use at most SHARE_SECONDS of it a day. Admins have no share of their own: only the shared time
// limits them.
//  - A day is the allowance's own: since Hugging Face last filled it up, or the last 24 hours if that
//    can't be read.
//  - Starting something books what it may use (COST in gpu-budget.ts). When it finishes, the booking
//    shrinks to what it used, so a quick picture costs less than it booked. Something whose page was
//    closed before it finished keeps its whole booking.
//  - Only this server books and settles, with the secret key, so nobody can change their own count.

import { allowanceLeft } from "./gpu-budget";
import { serverClient } from "./supabase";

/** How much of the allowance each person may use a day: 10 minutes, or PLAYGROUND_SHARE_MINUTES. */
export const SHARE_SECONDS = (() => {
  const minutes = Number(process.env.PLAYGROUND_SHARE_MINUTES);
  return Math.round((process.env.PLAYGROUND_SHARE_MINUTES && Number.isFinite(minutes) && minutes > 0 ? minutes : 10) * 60);
})();

const DAY_MS = 86_400_000;

/** When the current GPU day began (its allowance resets once a day), or a day ago if that isn't known. */
export async function dayStart(): Promise<string> {
  const now = Date.now();
  const resetsAt = (await allowanceLeft())?.resetsAt;
  const began = resetsAt && resetsAt > now && resetsAt - DAY_MS <= now ? resetsAt - DAY_MS : now - DAY_MS;
  return new Date(began).toISOString();
}

export type Booked =
  /** booked (`id` is null for admins, who aren't booked) */
  | { ok: true; id: string | null }
  /** "used": not enough of their share left; "error": the count couldn't be checked */
  | { ok: false; why: "used" | "error" };

/** Books `cost` seconds of `person`'s share for something they're about to start. */
export async function book(person: string, isAdmin: boolean, cost: number): Promise<Booked> {
  if (isAdmin) return { ok: true, id: null };
  if (cost > SHARE_SECONDS) return { ok: false, why: "used" };
  const db = serverClient();
  if (!db) return { ok: false, why: "error" };
  const { data, error } = await db.rpc("book_playground_gpu", { person, cost: Math.ceil(cost), share: SHARE_SECONDS, since: await dayStart() });
  if (error) {
    console.error("[gpu-share] can't book:", error.message);
    return { ok: false, why: "error" };
  }
  return typeof data === "string" ? { ok: true, id: data } : { ok: false, why: "used" };
}

/** Ties a booking to the job it started, so the job can settle it when it finishes. */
export async function attach(id: string | null, job: string) {
  if (!id) return;
  const { error } = (await serverClient()?.from("playground_gpu_use").update({ job }).eq("id", id)) ?? {};
  // the booking stays whole: it's cleared out after two days
  if (error) console.error("[gpu-share] can't tie a booking to its job:", error.message);
}

/** Gives back a booking whose job never started. */
export async function unbook(id: string | null) {
  if (!id) return;
  const { error } = (await serverClient()?.from("playground_gpu_use").delete().eq("id", id).is("job", null)) ?? {};
  if (error) console.error("[gpu-share] can't give a booking back:", error.message);
}

/** Once a job has finished or failed, counts it for what it used: `used` seconds if the Space measured
 *  them, otherwise how long it ran times `factor` (2 on the full GPU). Never more than it booked, and
 *  only the first time; jobs nobody booked (admins') are left alone. */
export async function settle(job: string, used: number | null | undefined, factor = 1) {
  const db = serverClient();
  if (!db) return;
  const { error } = await db.rpc("settle_playground_gpu", {
    job_id: job,
    used: typeof used === "number" && Number.isFinite(used) ? Math.ceil(used) : null,
    factor,
  });
  if (error) console.error("[gpu-share] can't settle a job:", error.message);
}

/** Seconds of `person`'s share left today; null for admins, or if it can't be read. */
export async function shareLeft(person: string, isAdmin: boolean): Promise<number | null> {
  if (isAdmin) return null;
  const db = serverClient();
  if (!db) return null;
  const { data, error } = await db
    .from("playground_gpu_use")
    .select("seconds")
    .eq("user_id", person)
    .gte("started_at", await dayStart())
    .limit(1000);
  if (error) {
    console.error("[gpu-share] can't read someone's share:", error.message);
    return null;
  }
  const used = (data as { seconds: number }[]).reduce((n, r) => n + r.seconds, 0);
  return Math.max(0, SHARE_SECONDS - used);
}
