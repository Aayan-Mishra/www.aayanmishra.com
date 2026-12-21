// The Playground's log, for the admins running the beta (app/playground/admin/logs): what people start,
// what's made, what fails or is refused, and what they delete. One row each, in Supabase
// (supabase/migrations/…_playground_logs.sql), written only by this server with the secret key and kept
// 90 days. Writing happens after the response has gone, so it never slows anyone down, and a row that
// can't be written is only a gap in the log. It's also how something whose page was closed before it was
// done is found again (./running.ts).

import { after } from "next/server";
import { serverClient } from "./supabase";

export type EventKind = "started" | "made" | "failed" | "refused" | "deleted";
/** what it was for: a picture, a video, either (Auto), or a video redrawn at 2K */
export type EventWhat = "image" | "video" | "either" | "2k";

/** Why something wasn't started, as the log shows it (components/playground/logs.tsx). */
export type Refusal = "library-full" | "gpu-out" | "too-many" | "share-used" | "too-big-for-share" | "check-failed";

let missing = false;

/** Notes that `person` did something. Never throws. */
export function logEvent(
  person: string,
  kind: EventKind,
  e: { what?: EventWhat; job?: string; prompt?: string; detail?: Record<string, string | number | boolean | null | undefined> } = {},
) {
  after(async () => {
    const db = serverClient();
    if (!db || missing) return;
    try {
      const { error } = await db.rpc("log_playground_event", {
        person,
        event_kind: kind,
        event_what: e.what ?? null,
        event_job: e.job ?? null,
        event_prompt: e.prompt?.slice(0, 2000) ?? null,
        event_detail: Object.fromEntries(
          Object.entries(e.detail ?? {})
            .filter(([, v]) => v !== undefined)
            .map(([k, v]) => [k, typeof v === "string" ? v.slice(0, 300) : v]),
        ),
      });
      if (error) {
        // the log's SQL hasn't been run yet: say so once, not on every request
        if (error.code === "PGRST202") {
          missing = true;
          console.warn("[events] the Playground log isn't set up yet: run supabase/migrations/20261216040000_playground_logs.sql");
        } else console.error("[events]", error.message);
      }
    } catch (err) {
      console.error("[events]", err instanceof Error ? err.message : err);
    }
  });
}
