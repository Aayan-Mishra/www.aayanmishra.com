// How today's GPU time splits into admin time (the reserve, lib/server/gpu-budget.ts) and everyone's time.
// Two counts go in:
//  - Hugging Face's: how much of the whole day's allowance is left. It's exact, but it doesn't say who used it,
//    and leaves out what's being made right now.
//  - The Playground's bookings (lib/server/gpu-share.ts): who started what. They include what's being made now,
//    but not what was used outside the Playground (Bloom's pictures, or trying the Spaces directly).
// So Hugging Face's decides how much is used, the bookings decide by whom, and whatever nobody booked was used
// outside the Playground. What admins make comes out of admin time first, then everyone's.
// Only arithmetic, in seconds, so it can be checked on its own.

const DAY_MS = 86_400_000;
/** The GPU day starts with the first thing that uses the GPU, which was booked a moment before that (longer if
 *  it had to queue): bookings this much older still belong to it. */
const START_SLACK_MS = 5 * 60_000;

export type Reading = { left: number; total: number | null; resetsAt: number | null };

/** The earliest booking that counts towards today. The allowance fills up a day after its first use; until
 *  it's used again no day is under way, so only what's just being started counts. */
export function dayBegan(reading: Reading | null, now = Date.now()): number {
  if (!reading) return now - DAY_MS;
  const { left, total, resetsAt } = reading;
  if (total !== null && left >= total) return now - START_SLACK_MS;
  if (resetsAt === null) return now - DAY_MS;
  return Math.min(resetsAt > now ? resetsAt - DAY_MS : now, now) - START_SLACK_MS;
}

export type Booking = { booked: number; seconds: number; settled: boolean; started_at: string };

/** Something that hasn't finished after this long never will (its page was closed): Hugging Face has counted
 *  what it used by then. A 2K upscale (it books `long` or more) can take much longer than the rest. */
const RUNS_MS = 15 * 60_000;
const LONG_RUNS_MS = 45 * 60_000;

/** Seconds booked for things still being made, which Hugging Face hasn't counted yet. */
export function stillMaking(rows: Booking[], long: number, now = Date.now()): number {
  return rows
    .filter((r) => !r.settled && now - Date.parse(r.started_at) < (r.booked >= long ? LONG_RUNS_MS : RUNS_MS))
    .reduce((n, r) => n + r.seconds, 0);
}

export type Split = {
  /** seconds left in all, of admin time, and of everyone's: the last two always add up to the first */
  left: number;
  admin: number;
  everyone: number;
  /** what's used of each, and by whom; null if Hugging Face doesn't say how long the whole day is */
  used: {
    admin: { all: number; outside: number };
    everyone: { all: number; people: number; admins: number; outside: number };
  } | null;
};

/** `reserve` is how much of the day is admin time. `booked` is what's been booked today: by everyone, by
 *  admins, and what's still being made. */
export function splitDay({ left: says, total }: Reading, reserve: number, booked: { all: number; admins: number; making: number }): Split {
  const left = Math.max(0, Math.min(says, total ?? Infinity) - booked.making);
  const used = total === null ? null : total - left;
  // a page closed before it finished keeps its whole booking, but admins can't have used more than was used
  const admins = used === null ? booked.admins : Math.min(booked.admins, used);
  const size = Math.min(reserve, total ?? Infinity);
  const admin = Math.min(left, Math.max(0, size - admins));
  const everyone = left - admin;
  if (total === null || used === null) return { left, admin, everyone, used: null };

  const fromAdmin = Math.min(admins, size);
  const adminUsed = size - admin;
  const everyoneUsed = total - size - everyone;
  const extra = admins - fromAdmin;
  const people = Math.min(Math.max(0, booked.all - booked.admins), everyoneUsed - extra);
  return {
    left,
    admin,
    everyone,
    used: {
      // more than admins made: so much was used outside the Playground that it ate into admin time
      admin: { all: adminUsed, outside: adminUsed - fromAdmin },
      everyone: { all: everyoneUsed, people, admins: extra, outside: everyoneUsed - extra - people },
    },
  };
}
