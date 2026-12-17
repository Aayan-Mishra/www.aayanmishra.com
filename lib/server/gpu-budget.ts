// Keeps part of the account's daily ZeroGPU allowance back from visitors, so Aayan (and anyone testing or
// updating the Spaces with his account) always has some left. OdysseyXL and Odyssey Pro both spend this one
// allowance, because the site calls both Spaces with HF_TOKEN. The reserve is also the Odyssey Playground
// admins': what they make comes out of it first, and only once they've used it all do they draw on the time
// everyone else shares. lib/server/gpu-share.ts books what admins make, and the database adds it up
// (supabase/migrations/…_playground_reserve.sql); until that's set up, the whole reserve is kept back.
//
// Hugging Face reports what's left at /api/spaces/zero-gpu/quota, which needs HF_TOKEN to have "Read access
// to your billing usage" (user.billing.read). Without it nothing is held back: the site works as before and
// the allowance itself is the only limit.

import "server-only";
import { serverClient } from "./supabase";

const QUOTA_URL = "https://huggingface.co/api/spaces/zero-gpu/quota";
/** how long one reading of the allowance is trusted */
const FRESH_MS = 30_000;
const DAY_MS = 86_400_000;

/** Seconds of the daily allowance visitors can't use: 10 minutes, or ODYSSEY_RESERVE_MINUTES. */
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

/** GPU-seconds left today, the whole day's allowance (null if Hugging Face doesn't say), when it fills up
 *  again, and how much of what's left is the reserve the admins haven't used yet (never more than what's
 *  left) */
type Allowance = { left: number; total: number | null; resetsAt: number | null; reserve: number };

let reading: { at: number; allowance: Promise<Allowance | null> } | null = null;
/** what this server has started since the last reading, which Hugging Face may not show yet */
let startedSince = 0;
/** of that, what admins started, which comes out of the reserve first */
let adminSince = 0;
let warned = false;
let warnedReserve = false;

/** When the GPU day that ends at `resetsAt` began (the allowance fills up once a day), or a day ago if that
 *  isn't known. */
export function dayBegan(resetsAt: number | null | undefined, now = Date.now()) {
  return resetsAt && resetsAt > now && resetsAt - DAY_MS <= now ? resetsAt - DAY_MS : now - DAY_MS;
}

async function readAllowance(): Promise<Allowance | null> {
  const token = process.env.HF_TOKEN;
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
        console.warn(`[gpu-budget] can't read the ZeroGPU allowance (HTTP ${res.status}), so none is held back; HF_TOKEN needs user.billing.read`);
      }
      return null;
    }
    const data = (await res.json()) as { current?: unknown; base?: unknown; resetsAt?: unknown };
    if (typeof data.current !== "number" || !Number.isFinite(data.current)) return null;
    const parsed = typeof data.resetsAt === "string" ? Date.parse(data.resetsAt) : NaN;
    const resetsAt = Number.isFinite(parsed) ? parsed : null;
    const total = typeof data.base === "number" && Number.isFinite(data.base) && data.base > 0 ? data.base : null;
    return { left: data.current, total, resetsAt, reserve: Math.max(0, RESERVE_SECONDS - (await reserveUsed(resetsAt))) };
  } catch {
    return null;
  }
}

/** Seconds of GPU time the Playground's admins have used today. 0 if it can't be read, so the whole reserve
 *  is kept back from everyone else, as it was before admins used it first. */
async function reserveUsed(resetsAt: number | null): Promise<number> {
  const db = serverClient();
  if (!db || !RESERVE_SECONDS) return 0;
  try {
    const { data, error } = await db
      .rpc("playground_reserve_used", { since: new Date(dayBegan(resetsAt)).toISOString() })
      .abortSignal(AbortSignal.timeout(4000));
    if (error) throw new Error(error.message);
    return typeof data === "number" && Number.isFinite(data) ? Math.max(0, data) : 0;
  } catch (e) {
    if (!warnedReserve) {
      warnedReserve = true;
      console.warn("[gpu-budget] can't read how much of the reserve admins have used, so all of it is kept back:", e instanceof Error ? e.message : e);
    }
    return 0;
  }
}

/** What's left of today's allowance in GPU-seconds, less what this server has started since it last
 *  asked, and how much of that is the admins' reserve; null if it can't be read. */
export async function allowanceLeft(): Promise<Allowance | null> {
  if (!reading || Date.now() - reading.at > FRESH_MS) {
    reading = { at: Date.now(), allowance: readAllowance() };
    startedSince = 0;
    adminSince = 0;
  }
  const allowance = await reading.allowance;
  if (!allowance) return null;
  const left = allowance.left - startedSince;
  return { ...allowance, left, reserve: Math.max(0, Math.min(left, allowance.reserve - adminSince)) };
}

/** True if someone may start a job that uses about `cost` GPU-seconds: a visitor without eating into what's
 *  left of the reserve, an admin without running out. When the allowance can't be read, it says yes and the
 *  allowance itself is the limit. */
export async function visitorsMay(cost: number, who?: { admin: boolean }): Promise<boolean> {
  const allowance = await allowanceLeft();
  return !allowance || allowance.left - cost >= (who?.admin ? 0 : allowance.reserve);
}

/** Counts a job this server just started, until the next reading includes it. An admin's comes out of the
 *  reserve first. */
export function started(cost: number, who?: { admin: boolean }) {
  startedSince += cost;
  if (who?.admin) adminSince += cost;
}

/** When the allowance comes back, in words for a visitor: "in about 5 hours". */
export async function backIn(): Promise<string> {
  const resetsAt = (await allowanceLeft())?.resetsAt;
  if (!resetsAt) return "tomorrow";
  const hours = Math.ceil((resetsAt - Date.now()) / 3_600_000);
  return hours <= 1 ? "within the hour" : `in about ${hours} hours`;
}
