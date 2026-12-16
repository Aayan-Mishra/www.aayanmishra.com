// Rate limits every server instance shares, kept in Supabase (supabase/migrations/…_playground_security.sql).
// On Vercel each instance has its own memory, so limits kept in memory could be got around by requests
// landing on different instances. What's counted (an IP address, an account, a ticket) is scrambled
// first, so the database never holds it as it is.
// If Supabase isn't set up or can't be reached, each instance falls back to counting in its own memory,
// as before: a little looser, never wide open.

import { serverClient } from "./supabase";
import { scramble } from "./tickets";

export type Rule = { windowMs: number; max: number };

const memory = new Map<string, number[]>();
let warned = 0;

function warn(message: string) {
  // at most once a minute
  if (Date.now() - warned < 60_000) return;
  warned = Date.now();
  console.error(`[rate-limit] counting in memory instead: ${message}`);
}

/** The fallback: hits in this instance's memory, in the same windows. */
function inMemory(bucket: string, rules: Rule[]) {
  const now = Date.now();
  const longest = Math.max(...rules.map((r) => r.windowMs));
  const recent = (memory.get(bucket) ?? []).filter((t) => now - t < longest);
  recent.push(now);
  memory.set(bucket, recent);
  if (memory.size > 20_000) for (const [k, v] of memory) if (!v.some((t) => now - t < longest)) memory.delete(k);
  return rules.every(({ windowMs, max }) => recent.filter((t) => now - t < windowMs).length <= max);
}

const bucketOf = (kind: string, who: string) => `${kind}:${scramble(who)}`;
const seconds = (ms: number) => Math.max(1, Math.round(ms / 1000));

/** Counts one hit of `kind` for `who` (an IP address, an account id, a ticket), and says whether it's
 *  within every rule. Hits over a limit still count, so a flood stays refused until its window ends. */
export async function limit(kind: string, who: string, rules: Rule[]): Promise<boolean> {
  const bucket = bucketOf(kind, who);
  const db = serverClient();
  if (db) {
    const { data, error } = await db.rpc("hit_rate_limit", {
      bucket,
      windows: rules.map((r) => seconds(r.windowMs)),
      maxes: rules.map((r) => r.max),
    });
    if (!error && typeof data === "boolean") return data;
    warn(error?.message ?? "no answer");
  }
  return inMemory(bucket, rules);
}

/** How many hits `kind` has for `who` in the current window of `windowMs`, without counting one. */
export async function hitsSoFar(kind: string, who: string, windowMs: number): Promise<number> {
  const bucket = bucketOf(kind, who);
  const db = serverClient();
  if (db) {
    const { data, error } = await db.rpc("rate_limit_hits", { bucket, window_seconds: seconds(windowMs) });
    if (!error && typeof data === "number") return data;
    warn(error?.message ?? "no answer");
  }
  const now = Date.now();
  return (memory.get(bucket) ?? []).filter((t) => now - t < windowMs).length;
}
