// Server-side protection for /api/chat: ended conversations and a per-visitor rate limit.
//
// Both live in this server's memory. That holds on one long-running server (and in dev),
// but on serverless hosting each instance has its own memory and it resets on cold starts.
// For a hard guarantee, move these two maps to a shared store (e.g. Redis via the Vercel Marketplace).

import type { EndReason } from "../safety";

const ended = new Map<string, { reason: EndReason; at: number }>();
const hits = new Map<string, number[]>();

// Per visitor: a burst limit, and an hourly one so a single person can't use up the AI
// providers' daily allowance (Groq's free tier covers roughly 40-50 questions a day).
const LIMITS = [
  { windowMs: 60_000, max: 15 },
  { windowMs: 60 * 60_000, max: 60 },
];

// Photos for Stallion, on top of the limits above, so one visitor can't use up its endpoint.
const PHOTO_LIMITS = [
  { windowMs: 60_000, max: 4 },
  { windowMs: 60 * 60_000, max: 20 },
];
const photoHits = new Map<string, number[]>();

// Images from OdysseyXL: each one spends ZeroGPU time from the site owner's allowance.
const IMAGE_LIMITS = [
  { windowMs: 60_000, max: 2 },
  { windowMs: 60 * 60_000, max: 8 },
];
const imageHits = new Map<string, number[]>();

// Proteins folded with FRACTAL: a second of GPU time each, then a few seconds of CPU.
const FOLD_LIMITS = [
  { windowMs: 60_000, max: 3 },
  { windowMs: 60 * 60_000, max: 15 },
];
const foldHits = new Map<string, number[]>();

export function markEnded(conversationId: string, reason: EndReason) {
  ended.set(conversationId, { reason, at: Date.now() });
}

export function endedReason(conversationId: string) {
  return ended.get(conversationId)?.reason;
}

function check(map: Map<string, number[]>, limits: typeof LIMITS, visitor: string) {
  const now = Date.now();
  const longest = Math.max(...limits.map((l) => l.windowMs));
  const recent = (map.get(visitor) ?? []).filter((t) => now - t < longest);
  map.set(visitor, recent);
  if (limits.some(({ windowMs, max }) => recent.filter((t) => now - t < windowMs).length >= max)) return false;
  recent.push(now);
  // keep the map from growing forever
  if (map.size > 5000) for (const [k, v] of map) if (!v.some((t) => now - t < longest)) map.delete(k);
  return true;
}

/** True if this visitor may send another message now. */
export const allow = (visitor: string) => check(hits, LIMITS, visitor);

/** True if this visitor may send another photo for Stallion now. */
export const allowPhoto = (visitor: string) => check(photoHits, PHOTO_LIMITS, visitor);

/** True if this visitor may have another image made now. */
export const allowImage = (visitor: string) => check(imageHits, IMAGE_LIMITS, visitor);

/** True if this visitor may fold another protein now. */
export const allowFold = (visitor: string) => check(foldHits, FOLD_LIMITS, visitor);
