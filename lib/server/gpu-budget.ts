// Keeps part of the account's daily ZeroGPU allowance back from visitors, so Aayan (and anyone testing or
// updating the Spaces with his account) always has some left. OdysseyXL and Odyssey Pro both spend this one
// allowance, because the site calls both Spaces with HF_TOKEN. Odyssey Playground's admins may use the
// reserve too: it's kept for them.
//
// Hugging Face reports what's left at /api/spaces/zero-gpu/quota, which needs HF_TOKEN to have "Read access
// to your billing usage" (user.billing.read). Without it nothing is held back: the site works as before and
// the allowance itself is the only limit.

const QUOTA_URL = "https://huggingface.co/api/spaces/zero-gpu/quota";
/** how long one reading of the allowance is trusted */
const FRESH_MS = 30_000;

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

/** GPU-seconds left today, the whole day's allowance (null if Hugging Face doesn't say), and when it
 *  fills up again */
type Allowance = { left: number; total: number | null; resetsAt: number | null };

let reading: { at: number; allowance: Promise<Allowance | null> } | null = null;
/** what this server has started since the last reading, which Hugging Face may not show yet */
let startedSince = 0;
let warned = false;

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
    const resets = typeof data.resetsAt === "string" ? Date.parse(data.resetsAt) : NaN;
    const total = typeof data.base === "number" && Number.isFinite(data.base) && data.base > 0 ? data.base : null;
    return { left: data.current, total, resetsAt: Number.isFinite(resets) ? resets : null };
  } catch {
    return null;
  }
}

/** What's left of today's allowance in GPU-seconds, less what this server has started since it last
 *  asked; null if it can't be read. */
export async function allowanceLeft(): Promise<Allowance | null> {
  if (!reading || Date.now() - reading.at > FRESH_MS) {
    reading = { at: Date.now(), allowance: readAllowance() };
    startedSince = 0;
  }
  const allowance = await reading.allowance;
  return allowance && { ...allowance, left: allowance.left - startedSince };
}

/** True if a visitor may start a job that uses about `cost` GPU-seconds without eating into the reserve,
 *  or, for an admin, without running out. When the allowance can't be read, it says yes and the allowance
 *  itself is the limit. */
export async function visitorsMay(cost: number, who?: { admin: boolean }): Promise<boolean> {
  const allowance = await allowanceLeft();
  return !allowance || allowance.left - cost >= (who?.admin ? 0 : RESERVE_SECONDS);
}

/** Counts a job this server just started, until the next reading includes it. */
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
