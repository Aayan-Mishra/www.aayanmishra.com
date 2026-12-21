// POST /api/bench: the Odyssey Pro benchmark (`obench publish`, on the computer that runs it) sends the
// results of each run here, for the Playground's Benchmark page (lib/server/bench.ts). Only with the secret
// the two share (BENCH_PUBLISH_SECRET), and never from a web page: nothing a visitor's browser sends gets in.
// Each result is checked field by field (lib/bench.ts) before it's saved; sending one again replaces it.

import { createHash, timingSafeEqual } from "node:crypto";
import { readRow, type BenchRow } from "@/lib/bench";
import { forgetBench } from "@/lib/server/bench";
import type { Rule } from "@/lib/server/rate-limit";
import { limit } from "@/lib/server/rate-limit";
import { visitorOf } from "@/lib/server/request";
import { serverClient } from "@/lib/server/supabase";

const MAX_BYTES = 1_000_000;
const MAX_ROWS = 2000;
// a run sends a batch or two; this leaves room to retry, not to guess the secret
const PUBLISH_LIMITS: Rule[] = [
  { windowMs: 60_000, max: 10 },
  { windowMs: 60 * 60_000, max: 60 },
];

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Compares the secret in constant time, whatever its length. */
function matches(given: string, secret: string) {
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}

export async function POST(req: Request) {
  const secret = (process.env.BENCH_PUBLISH_SECRET ?? "").trim();
  if (secret.length < 32) return json({ error: "Publishing isn't set up on this site." }, 503);
  // a browser always says where a request came from; the benchmark never does
  if (req.headers.get("origin") || req.headers.get("sec-fetch-site") || req.headers.get("cookie")) {
    return json({ error: "Not from a web page." }, 403);
  }
  if (!(await limit("bench-publish", visitorOf(req), PUBLISH_LIMITS))) {
    return json({ error: "Too many tries. Wait a minute." }, 429);
  }
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ") || !matches(auth.slice(7).trim(), secret)) {
    return json({ error: "That isn't the publishing secret." }, 401);
  }
  if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    return json({ error: "Send JSON." }, 415);
  }
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return json({ error: "Too big: send fewer at once." }, 413);
  const text = await req.text();
  if (text.length > MAX_BYTES) return json({ error: "Too big: send fewer at once." }, 413);

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: "That isn't JSON." }, 400);
  }
  const list = (body as { pictures?: unknown })?.pictures;
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_ROWS) {
    return json({ error: `Send {"pictures": [...]}, with 1 to ${MAX_ROWS} of them.` }, 400);
  }
  const rows: BenchRow[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < list.length; i++) {
    const row = readRow(list[i]);
    if (!row) return json({ error: `Picture ${i + 1} isn't right: check its model, request, kind and numbers.` }, 400);
    const key = `${row.model}|${row.request}|${row.seed}`;
    if (seen.has(key)) return json({ error: `Picture ${i + 1} is in the list twice.` }, 400);
    seen.add(key);
    rows.push(row);
  }

  const db = serverClient();
  if (!db) return json({ error: "The database isn't set up on this site." }, 503);
  const { error } = await db
    .from("bench_pictures")
    .upsert(rows.map((r) => ({ ...r, published_at: new Date().toISOString() })), { onConflict: "model,request,seed" });
  if (error) {
    console.error("[bench] couldn't save:", error.message);
    return json({ error: "Couldn't save them. Has supabase/migrations/…_playground_benchmark.sql been run?" }, 500);
  }
  forgetBench();
  return json({ saved: rows.length });
}
