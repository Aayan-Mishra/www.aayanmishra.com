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
const LONGEST = Math.max(...LIMITS.map((l) => l.windowMs));

export function markEnded(conversationId: string, reason: EndReason) {
  ended.set(conversationId, { reason, at: Date.now() });
}

export function endedReason(conversationId: string) {
  return ended.get(conversationId)?.reason;
}

/** True if this visitor may send another message now. */
export function allow(visitor: string) {
  const now = Date.now();
  const recent = (hits.get(visitor) ?? []).filter((t) => now - t < LONGEST);
  hits.set(visitor, recent);
  if (LIMITS.some(({ windowMs, max }) => recent.filter((t) => now - t < windowMs).length >= max)) return false;
  recent.push(now);
  // keep the map from growing forever
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some((t) => now - t < LONGEST)) hits.delete(k);
  return true;
}
