// Thumbs up or down on what people made in the Playground, in Supabase
// (supabase/migrations/…_playground_ratings.sql). People rate their own things, and admins see everyone's on
// the Logs page. Until that SQL has been run, there are no ratings and nobody's asked for one.

import type { Rating } from "@/lib/playground-ratings";
import { supabase } from "./supabase";

/** the database's answer when that SQL hasn't been run: no such table, or no such function */
const NOT_THERE = new Set(["42P01", "PGRST205", "PGRST202"]);

/** `person`'s ratings (the person signed in), by the id of the thing in their Library. Null if they can't be
 *  read, or aren't set up. */
export async function myRatings(person: string): Promise<Record<string, Rating> | null> {
  const db = await supabase();
  // an admin could read everyone's, so whose is asked for too
  const { data, error } = await db.from("playground_ratings").select("item_id, good, reasons").eq("user_id", person).order("rated_at", { ascending: false }).limit(1000);
  if (error) {
    if (!NOT_THERE.has(error.code)) console.error("[ratings]", error.message);
    return null;
  }
  return Object.fromEntries((data as { item_id: string | null; good: boolean; reasons: string[] }[]).flatMap((r) => (r.item_id ? [[r.item_id, { good: r.good, reasons: r.reasons }]] : [])));
}

/** Rates one of the signed-in person's own things, or takes the rating back. False if it isn't theirs. */
export async function rate(item: string, rating: Rating | null): Promise<boolean> {
  const db = await supabase();
  const { data, error } = await db.rpc("rate_playground_item", { item, good: rating?.good ?? null, reasons: rating?.reasons ?? [] });
  if (error) throw error;
  return data === true;
}

/** How many got a thumbs up and a thumbs down, and what was off about how many. */
export type RatingCounts = { image: { up: number; down: number }; video: { up: number; down: number }; reasons: { reason: string; n: number }[] };

/** Admins: the last `days` days of ratings, most common reason first. Null if they aren't set up. */
export async function ratingCounts(days: number): Promise<RatingCounts | null> {
  const db = await supabase();
  const { data, error } = await db.rpc("playground_admin_ratings", { days });
  if (error) {
    if (NOT_THERE.has(error.code)) return null;
    throw error;
  }
  const counts: RatingCounts = { image: { up: 0, down: 0 }, video: { up: 0, down: 0 }, reasons: [] };
  const reasons = new Map<string, number>();
  for (const { kind, what, n } of data as { kind: "image" | "video"; what: string; n: number }[]) {
    if (what === "+") counts[kind].up = n;
    else if (what === "-") counts[kind].down = n;
    else reasons.set(what, (reasons.get(what) ?? 0) + n);
  }
  counts.reasons = [...reasons].map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n);
  return counts;
}

/** Admins: the ratings of what these jobs made, by job. Empty if they aren't set up. */
export async function ratingsOf(jobs: string[]): Promise<Map<string, Rating>> {
  if (!jobs.length) return new Map();
  const db = await supabase();
  const { data, error } = await db.from("playground_ratings").select("job, good, reasons").in("job", jobs);
  if (error) {
    if (NOT_THERE.has(error.code)) return new Map();
    throw error;
  }
  return new Map((data as ({ job: string } & Rating)[]).map(({ job, good, reasons }) => [job, { good, reasons }]));
}

/** Admins: the jobs whose results were liked, or weren't, most recently rated first: up to `limit` from
 *  before `before`, by one person if asked, and where the next lot starts if there are more. */
export async function ratedJobs(f: { good: boolean; person?: string; before?: string }, limit: number): Promise<{ jobs: string[]; next: string | null }> {
  const db = await supabase();
  let q = db.from("playground_ratings").select("job, rated_at").eq("good", f.good).order("rated_at", { ascending: false }).limit(limit + 1);
  if (f.person) q = q.eq("user_id", f.person);
  if (f.before) q = q.lt("rated_at", f.before);
  const { data, error } = await q;
  if (error) {
    if (NOT_THERE.has(error.code)) return { jobs: [], next: null };
    throw error;
  }
  const rows = data as { job: string; rated_at: string }[];
  const page = rows.slice(0, limit);
  return { jobs: page.map((r) => r.job), next: rows.length > limit ? page.at(-1)!.rated_at : null };
}
