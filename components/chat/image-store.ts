// What each image card is making, keyed by its generate_image step's id. It lives outside the card,
// so switching chats or views doesn't lose a picture or start it again, and so Bloom can hold its pen
// while one is being made (components/chat/message.tsx). OdysseyXL makes each one in a single request to
// /api/odyssey.

import type { ImageRequest, Made } from "@/lib/server/odyssey";

export type Job =
  | { phase: "making"; started: number }
  | { phase: "done"; made: Made }
  | { phase: "error"; error: string; retry: boolean; resting?: string };

const jobs = new Map<string, Job>();
const listeners = new Set<() => void>();

function set(id: string, job: Job) {
  jobs.set(id, job);
  listeners.forEach((l) => l());
}

export const getJob = (id: string) => jobs.get(id);
export const isMaking = (id: string) => jobs.get(id)?.phase === "making";
export function subscribeJobs(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

async function post(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await fetch("/api/odyssey", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return { error: "Something went wrong on the site. Try again.", retry: true };
  }
}

/** Makes what step `id` asked for. Does nothing if it's already being made. */
export async function make(id: string, request: ImageRequest, ticket: string) {
  if (isMaking(id)) return;
  set(id, { phase: "making", started: Date.now() });
  try {
    const out = await post({ action: "xl", request, ticket });
    if (out.made) return set(id, { phase: "done", made: out.made as Made });
    set(id, {
      phase: "error",
      error: typeof out.error === "string" ? out.error : "It couldn't be made just now.",
      retry: out.retry !== false,
      // out of GPU time for today: when it's back, and the card goes to sleep
      ...(typeof out.resting === "string" && { resting: out.resting.slice(0, 40) }),
    });
  } catch {
    set(id, { phase: "error", error: "Couldn't reach the site. Check your connection and try again.", retry: true });
  }
}
