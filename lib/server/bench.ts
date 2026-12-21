// The benchmark's results for the Playground's Benchmark page, read from the database's bench_pictures table
// (supabase/migrations/…_playground_benchmark.sql), where the benchmark sends them after each run (app/api/
// bench/route.ts). Each server instance keeps what it read for a few minutes. If the table isn't there yet,
// is empty or can't be read, the page uses the copy of the results kept with the site instead.

import "server-only";
import { readRow, summarise, type BenchData, type BenchRow } from "@/lib/bench";
import snapshot from "@/lib/bench-snapshot.json";
import { serverClient } from "./supabase";

const FRESH_MS = 10 * 60_000;
const PAGE = 1000; // the most rows Supabase hands back at once
const MAX_PAGES = 50;
const COLUMNS = "model, request, kind, prompt, seed, checks_passed, checks_total, by_eye, seconds, megapixels, made_at";

let kept: { at: number; data: BenchData } | null = null;

async function fromDatabase(): Promise<BenchRow[] | null> {
  const db = serverClient();
  if (!db) return null;
  const rows: BenchRow[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await db
      .from("bench_pictures")
      .select(COLUMNS)
      .order("model")
      .order("request")
      .order("seed")
      .range(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) {
      // bigint and real come back as numbers here, but check every row anyway
      const row = readRow({ ...r, seed: Number(r.seed) });
      if (row) rows.push(row);
    }
    if ((data ?? []).length < PAGE) break;
  }
  return rows;
}

function fromSnapshot(): BenchRow[] {
  return (snapshot.pictures as unknown[]).map(readRow).filter((r): r is BenchRow => r !== null);
}

/** The results, summed for the page. */
export async function benchData(): Promise<BenchData> {
  if (kept && Date.now() - kept.at < FRESH_MS) return kept.data;
  let rows: BenchRow[] | null = null;
  try {
    rows = await fromDatabase();
  } catch (e) {
    console.error("[bench] using the copy kept with the site:", e instanceof Error ? e.message : e);
  }
  const data = rows?.length ? summarise(rows, true) : summarise(fromSnapshot(), false);
  kept = { at: Date.now(), data };
  return data;
}

/** After new results arrive, so this instance reads them again next time. */
export function forgetBench() {
  kept = null;
}
