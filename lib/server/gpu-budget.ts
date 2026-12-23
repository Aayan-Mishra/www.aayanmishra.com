// The account's daily ZeroGPU allowance, which OdysseyXL and Odyssey Pro both spend (the site calls both Spaces
// with HF_TOKEN), in two parts:
//  - Admin time (the reserve): only for the Odyssey Playground's admins, who use it first.
//  - Everyone's time: the rest, for people in the Playground, Bloom's pictures, and admins once admin time is
//    used up.
// lib/server/gpu-share.ts books what each person makes, the database adds up the admins' part
// (supabase/migrations/…_playground_reserve.sql), and lib/server/gpu-split.ts works out what's left of each.
//
// Hugging Face reports what's left at /api/spaces/zero-gpu/quota, which needs HF_TOKEN to have "Read access
// to your billing usage" (user.billing.read). Without it nothing is held back: the site works as before and
// the allowance itself is the only limit.

import "server-only";
import { dayBegan, splitDay, stillMaking, type Booking, type Reading, type Split } from "./gpu-split";
import { serverClient } from "./supabase";

const QUOTA_URL = "https://huggingface.co/api/spaces/zero-gpu/quota";
/** how long one reading of the allowance is trusted */
const FRESH_MS = 30_000;

/** Seconds of the daily allowance that are admin time: 10 minutes, or ODYSSEY_RESERVE_MINUTES. */
export const RESERVE_SECONDS = (() => {
  const minutes = Number(process.env.ODYSSEY_RESERVE_MINUTES);
  return (process.env.ODYSSEY_RESERVE_MINUTES && Number.isFinite(minutes) && minutes >= 0 ? minutes : 10) * 60;
})();

/** About how much of the allowance a job uses, measured on the Spaces with room for a fix or a cold start
 *  (a second on the full GPU counts twice, so filming dominates a video). */
export const COST = {
  xl: 20,
  proImage: 160,
  proVideo: 360,
  /** a 2K upscale books up to 15 minutes on the full GPU (spaces/odysseyxl, UPSCALE_SECONDS), counted
   *  twice, and ZeroGPU won't start it with less than that left; not yet measured, so the whole booking */
  upscale: 1800,
} as const;

/** Today's GPU time: how it splits, the whole day's length in seconds (null if Hugging Face doesn't say), when
 *  it fills up again, and the earliest booking that counts towards today. */
export type Allowance = Split & { total: number | null; resetsAt: number | null; since: number };

let reading: { at: number; allowance: Promise<Allowance | null> } | null = null;
/** seconds this server has started outside the Playground's bookings since the last reading, which Hugging Face
 *  may not show yet */
let startedSince = 0;
let warned = false;
let warnedBookings = false;

async function readAllowance(): Promise<Allowance | null> {
  const said = await readQuota();
  if (!said) return null;
  const since = dayBegan(said);
  const booked = await readBookings(since);
  return { ...splitDay(said, RESERVE_SECONDS, booked), total: said.total, resetsAt: said.resetsAt, since };
}

/** What Hugging Face says is left of the allowance of the account `token` belongs to: HF_TOKEN's, or the one
 *  Pantheon Playground's language models use (lib/server/pantheon.ts). */
export async function readQuota(token = process.env.HF_TOKEN): Promise<Reading | null> {
  if (!token) return null;
  try {
    const res = await fetch(QUOTA_URL, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    });
    if (!res.ok) {
      if (!warned) {
        warned = true;
        console.warn(`[gpu-budget] can't read the ZeroGPU allowance (HTTP ${res.status}), so none is held back; the token needs user.billing.read`);
      }
      return null;
    }
    const data = (await res.json()) as { current?: unknown; base?: unknown; resetsAt?: unknown };
    if (typeof data.current !== "number" || !Number.isFinite(data.current)) return null;
    const parsed = typeof data.resetsAt === "string" ? Date.parse(data.resetsAt) : NaN;
    return {
      left: data.current,
      total: typeof data.base === "number" && Number.isFinite(data.base) && data.base > 0 ? data.base : null,
      resetsAt: Number.isFinite(parsed) ? parsed : null,
    };
  } catch {
    return null;
  }
}

/** What's been booked in the Playground since `since`. Nothing if it can't be read, so all of admin time is
 *  kept back from everyone else. */
async function readBookings(since: number): Promise<{ all: number; admins: number; making: number }> {
  const db = serverClient();
  if (!db) return { all: 0, admins: 0, making: 0 };
  const from = new Date(since).toISOString();
  try {
    const [rows, admins] = await Promise.all([
      db.from("playground_gpu_use").select("booked,seconds,settled,started_at").gte("started_at", from).limit(1000).abortSignal(AbortSignal.timeout(4000)),
      db.rpc("playground_reserve_used", { since: from }).abortSignal(AbortSignal.timeout(4000)),
    ]);
    const error = rows.error ?? admins.error;
    if (error) throw new Error(error.message);
    const bookings = rows.data as Booking[];
    return {
      all: bookings.reduce((n, b) => n + b.seconds, 0),
      admins: typeof admins.data === "number" && Number.isFinite(admins.data) ? Math.max(0, admins.data) : 0,
      making: stillMaking(bookings, COST.upscale),
    };
  } catch (e) {
    if (!warnedBookings) {
      warnedBookings = true;
      console.warn("[gpu-budget] can't read who used today's GPU time, so all of admin time is kept back:", e instanceof Error ? e.message : e);
    }
    return { all: 0, admins: 0, making: 0 };
  }
}

/** Today's GPU time, from a reading at most `maxAgeMs` old, less what this server has started since; null if it
 *  can't be read. */
export async function allowanceLeft(maxAgeMs = FRESH_MS): Promise<Allowance | null> {
  if (!reading || Date.now() - reading.at > maxAgeMs) {
    reading = { at: Date.now(), allowance: readAllowance() };
    startedSince = 0;
  }
  const allowance = await reading.allowance;
  if (!allowance || !startedSince) return allowance;
  // it comes out of everyone's time, and out of admin time only if that runs out
  const left = Math.max(0, allowance.left - startedSince);
  const admin = Math.min(left, allowance.admin);
  return { ...allowance, left, admin, everyone: left - admin };
}

/** Something was just booked, given back or counted for what it used: read it all again next time. */
export function recount() {
  reading = null;
}

/** True if someone may start a job that uses about `cost` GPU-seconds: an admin from all that's left, anyone
 *  else from everyone's time only. When the allowance can't be read, it says yes and the allowance itself is
 *  the limit. */
export async function visitorsMay(cost: number, who?: { admin: boolean }): Promise<boolean> {
  const allowance = await allowanceLeft();
  return !allowance || cost <= (who?.admin ? allowance.left : allowance.everyone);
}

/** Counts a job this server just started that nobody booked (one of Bloom's pictures), until the next reading
 *  includes it. */
export function started(cost: number) {
  startedSince += cost;
}

/** When the allowance comes back, in words for a visitor: "in about 5 hours". */
export async function backIn(): Promise<string> {
  const resetsAt = (await allowanceLeft())?.resetsAt;
  if (!resetsAt) return "tomorrow";
  const hours = Math.ceil((resetsAt - Date.now()) / 3_600_000);
  return hours <= 1 ? "within the hour" : `in about ${hours} hours`;
}
