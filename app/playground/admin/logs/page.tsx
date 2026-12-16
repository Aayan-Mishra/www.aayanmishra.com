// /playground/admin/logs: how the Playground beta is going, for admins: everyone who has signed in, what
// was made each day, and the log of what people did (components/playground/logs.tsx). Anyone else gets a
// 404, and the database gives them nothing anyway (supabase/migrations/…_playground_logs.sql).

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Logs, type Filters } from "@/components/playground/logs";
import type { EventKind } from "@/lib/server/events";
import { dayStart } from "@/lib/server/gpu-share";
import { LOG_KINDS, logDays, logEntries, logPeople } from "@/lib/server/logs";
import { getAccess } from "@/lib/server/playground-access";
import { gpuLeft } from "@/lib/server/playground-gpu";

export const metadata: Metadata = {
  title: "Logs · Odyssey Playground",
  robots: { index: false, follow: false },
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** the database's answer when the log's SQL hasn't been run: no such function, or no such table */
const MISSING = new Set(["PGRST202", "PGRST205", "42P01", "42883"]);

export default async function LogsPage({ searchParams }: { searchParams: Promise<{ kind?: string; person?: string; before?: string }> }) {
  const access = await getAccess();
  if (access.state !== "in" || !access.viewer.isAdmin) notFound();
  const asked = await searchParams;
  const filters: Filters = {
    kind: LOG_KINDS.includes(asked.kind as EventKind) ? (asked.kind as EventKind) : undefined,
    person: asked.person && UUID.test(asked.person) ? asked.person : undefined,
    before: asked.before && !Number.isNaN(Date.parse(asked.before)) ? new Date(asked.before).toISOString() : undefined,
  };

  const [gpu, since] = await Promise.all([gpuLeft({ id: access.userId, isAdmin: true }), dayStart()]);
  let data: Parameters<typeof Logs>[0]["data"];
  try {
    const [people, days, log] = await Promise.all([logPeople(since), logDays(14), logEntries(filters)]);
    data = { people, days, ...log };
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (!code || !MISSING.has(code)) console.error("[logs]", e instanceof Error ? e.message : e);
    data = code && MISSING.has(code) ? "missing" : "error";
  }
  return <Logs viewer={access.viewer} waiting={access.waiting} gpu={gpu} data={data} filters={filters} />;
}
