// Server-side protection for the routes that spend this site's AI and GPU allowances: ended conversations,
// and the rate limits each route applies with lib/server/rate-limit.ts (shared by every server instance).
//
// Ended conversations live in this server's memory: on serverless hosting each instance has its own, so
// a conversation that was ended can carry on elsewhere, but Bloom ends it again the same way there.

import type { EndReason } from "../safety";
import type { Rule } from "./rate-limit";

const ended = new Map<string, { reason: EndReason; at: number }>();

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

// Per visitor: a burst limit, and an hourly one so a single person can't use up the AI
// providers' daily allowance (Groq's free tier covers roughly 40-50 questions a day).
export const CHAT_LIMITS: Rule[] = [
  { windowMs: MINUTE, max: 15 },
  { windowMs: HOUR, max: 60 },
];

// Photos for Stallion, on top of the limits above, so one visitor can't use up its endpoint.
export const PHOTO_LIMITS: Rule[] = [
  { windowMs: MINUTE, max: 4 },
  { windowMs: HOUR, max: 20 },
];

// Images from OdysseyXL: each one spends ZeroGPU time from the site owner's allowance.
export const IMAGE_LIMITS: Rule[] = [
  { windowMs: MINUTE, max: 2 },
  { windowMs: HOUR, max: 8 },
];

// Odyssey Pro jobs: a minute of GPU for an image, several of the biggest size for a video. Per
// account in the Playground, the only place that can start them.
export const PRO_LIMITS: Rule[] = [
  { windowMs: MINUTE, max: 1 },
  { windowMs: HOUR, max: 4 },
];

// Checks on a running job, every few seconds while it works: free for the GPU, but each is a request. Room
// for a couple of jobs, or the same one open in two tabs or on two devices.
export const POLL_LIMITS: Rule[] = [{ windowMs: MINUTE, max: 80 }];

// Thumbs up or down on what was made, and the reasons picked, each saved as it's clicked.
export const RATE_LIMITS: Rule[] = [{ windowMs: MINUTE, max: 60 }];

// Changes to a profile icon, each one a couple of requests to Supabase.
export const ICON_LIMITS: Rule[] = [
  { windowMs: MINUTE, max: 10 },
  { windowMs: HOUR, max: 40 },
];

// One of Bloom's tickets to make a picture can start it twice in each of two windows the ticket's life
// spans, at most: enough to try again after a failure, not to replay it on a loop.
export const TICKET_STARTS: Rule[] = [{ windowMs: 2 * HOUR, max: 2 }];

// A finished job is handed over a few times at most (a page that lost the answer can ask again): each
// hand-over carries the whole picture or video.
export const DONE_HANDOVERS = 3;

// Files from someone's Library: a page of thumbnails is one request each, a video a few, and the
// browser keeps what it has; each one is read from Supabase and passed on.
export const FILE_LIMITS: Rule[] = [
  { windowMs: MINUTE, max: 300 },
  { windowMs: HOUR, max: 2000 },
];

// Pictures added to a project's references: a few projects' worth at once, each one stored in Supabase.
export const REFERENCE_LIMITS: Rule[] = [
  { windowMs: MINUTE, max: 20 },
  { windowMs: HOUR, max: 100 },
];

// Pantheon Playground, per account. Every request, so asking whether a model has woken up yet can't be a flood;
// messages in quick succession; and a day's messages (DAILY_MESSAGES in lib/pantheon.ts), which admins don't have.
export const PANTHEON_REQUESTS: Rule[] = [{ windowMs: MINUTE, max: 30 }];
export const PANTHEON_LIMITS: Rule[] = [
  { windowMs: MINUTE, max: 8 },
  { windowMs: HOUR, max: 60 },
];
export const DAY = 24 * HOUR;

export function markEnded(conversationId: string, reason: EndReason) {
  ended.set(conversationId, { reason, at: Date.now() });
}

export function endedReason(conversationId: string) {
  return ended.get(conversationId)?.reason;
}
