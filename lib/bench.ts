// The Odyssey Pro benchmark, for the Playground's Benchmark page: which models are in it, what one result
// looks like, and the sums the page's charts are drawn from. The benchmark itself runs elsewhere and sends
// its results to /api/bench (app/api/bench/route.ts); lib/server/bench.ts reads them back. No React or
// server APIs here, so the page and the server share it.

export type BenchModel = {
  id: string;
  name: string;
  /** the name on two lines, under a bar */
  lines: [string, string];
  /** the maker's logo in public/images/bench, or null for Odyssey Pro's own mark */
  logo: string | null;
  ours?: boolean;
};

/** Every model the page knows, in the order they're listed. Results for any other model are refused. */
export const BENCH_MODELS: BenchModel[] = [
  { id: "odyssey-pro", name: "Odyssey Pro", lines: ["Odyssey", "Pro"], logo: null, ours: true },
  { id: "flux2-dev", name: "FLUX.2 [dev]", lines: ["FLUX.2", "[dev]"], logo: "/images/bench/bfl.png" },
  { id: "krea2-turbo", name: "Krea 2 Turbo", lines: ["Krea 2", "Turbo"], logo: "/images/bench/krea.png" },
  { id: "flux1-dev", name: "FLUX.1 [dev]", lines: ["FLUX.1", "[dev]"], logo: "/images/bench/bfl.png" },
  { id: "h3-image", name: "MiniMax H3-Image", lines: ["MiniMax", "H3-Image"], logo: "/images/bench/minimax.png" },
];

export const benchModel = (id: string) => BENCH_MODELS.find((m) => m.id === id);

/** The kinds of request, as the prompt set names them, and what the page calls them. */
export const BENCH_KINDS = [
  { id: "text", label: "Words" },
  { id: "count", label: "Counting" },
  { id: "attribute", label: "Colours" },
  { id: "position", label: "Position" },
  { id: "multi", label: "Several at once" },
  { id: "absence", label: "With no X" },
] as const;

export type BenchKind = (typeof BENCH_KINDS)[number]["id"];

/** One picture, judged: a row of the database's bench_pictures table. */
export type BenchRow = {
  model: string;
  request: string;
  kind: BenchKind;
  prompt: string;
  seed: number;
  checks_passed: number;
  checks_total: number;
  by_eye: boolean;
  seconds: number | null;
  megapixels: number | null;
  made_at: string;
};

/** For each model and request: pictures, fully right, checks passed, checks, and how many a person changed. */
export type BenchCell = [number, number, number, number, number];

/** What the page is sent: sums, not every row. */
export type BenchData = {
  /** when the newest picture was made (ISO), or null with no results */
  updated: string | null;
  /** from the database (true), or the copy kept with the site */
  live: boolean;
  /** the models with results, in BENCH_MODELS order */
  models: string[];
  requests: { id: string; kind: BenchKind; prompt: string }[];
  cells: Record<string, Record<string, BenchCell>>;
  /** each model's middle time per picture, in seconds, and its usual size */
  seconds: Record<string, number | null>;
  megapixels: Record<string, number | null>;
  pictures: number;
  byEye: number;
};

const KIND_IDS = new Set<string>(BENCH_KINDS.map((k) => k.id));
const MODEL_IDS = new Set(BENCH_MODELS.map((m) => m.id));
const REQUEST = /^[a-z]{2,12}-[0-9]{2,3}$/;
const isInt = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const isNum = (v: unknown, above: number, max: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v > above && v <= max;

/** A row as sent by the benchmark, checked field by field; null if anything about it is off. */
export function readRow(x: unknown): BenchRow | null {
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  const r = x as Record<string, unknown>;
  const made = typeof r.made_at === "string" && r.made_at.length <= 40 ? Date.parse(r.made_at) : NaN;
  if (
    typeof r.model !== "string" ||
    !MODEL_IDS.has(r.model) ||
    typeof r.request !== "string" ||
    !REQUEST.test(r.request) ||
    typeof r.kind !== "string" ||
    !KIND_IDS.has(r.kind) ||
    typeof r.prompt !== "string" ||
    r.prompt.trim().length < 1 ||
    r.prompt.length > 400 ||
    !isInt(r.seed, 0, Number.MAX_SAFE_INTEGER) ||
    !isInt(r.checks_total, 1, 20) ||
    !isInt(r.checks_passed, 0, r.checks_total as number) ||
    typeof r.by_eye !== "boolean" ||
    !(r.seconds === null || isNum(r.seconds, 0, 3599)) ||
    !(r.megapixels === null || isNum(r.megapixels, 0, 64)) ||
    !Number.isFinite(made) ||
    made > Date.now() + 86_400_000
  )
    return null;
  return {
    model: r.model,
    request: r.request,
    kind: r.kind as BenchKind,
    prompt: r.prompt.trim(),
    seed: r.seed,
    checks_passed: r.checks_passed as number,
    checks_total: r.checks_total,
    by_eye: r.by_eye,
    seconds: r.seconds as number | null,
    megapixels: r.megapixels as number | null,
    made_at: new Date(made).toISOString(),
  };
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** The sums the page draws from. */
export function summarise(rows: BenchRow[], live: boolean): BenchData {
  const cells: BenchData["cells"] = {};
  const requests = new Map<string, BenchData["requests"][number]>();
  const seconds: Record<string, number[]> = {};
  const sizes: Record<string, number[]> = {};
  let updated = 0;
  let byEye = 0;
  for (const r of rows) {
    const cell = ((cells[r.model] ??= {})[r.request] ??= [0, 0, 0, 0, 0]);
    cell[0] += 1;
    cell[1] += r.checks_passed === r.checks_total ? 1 : 0;
    cell[2] += r.checks_passed;
    cell[3] += r.checks_total;
    cell[4] += r.by_eye ? 1 : 0;
    if (!requests.has(r.request)) requests.set(r.request, { id: r.request, kind: r.kind, prompt: r.prompt });
    if (r.seconds) (seconds[r.model] ??= []).push(r.seconds);
    if (r.megapixels) (sizes[r.model] ??= []).push(r.megapixels);
    updated = Math.max(updated, Date.parse(r.made_at));
    byEye += r.by_eye ? 1 : 0;
  }
  const models = BENCH_MODELS.map((m) => m.id).filter((id) => cells[id]);
  const kindOrder = BENCH_KINDS.map((k) => k.id as string);
  return {
    updated: updated ? new Date(updated).toISOString() : null,
    live,
    models,
    requests: [...requests.values()].sort((a, b) => kindOrder.indexOf(a.kind) - kindOrder.indexOf(b.kind) || a.id.localeCompare(b.id)),
    cells,
    seconds: Object.fromEntries(models.map((m) => [m, median(seconds[m] ?? [])])),
    megapixels: Object.fromEntries(models.map((m) => [m, median(sizes[m] ?? [])])),
    pictures: rows.length,
    byEye,
  };
}

/** The requests every one of `models` has made (of one kind, if given): what they're all scored on. */
export function sharedRequests(data: BenchData, models: string[], kind: BenchKind | null = null) {
  return data.requests.filter((q) => (!kind || q.kind === kind) && models.every((m) => (data.cells[m]?.[q.id]?.[0] ?? 0) > 0));
}

/** The 95% Wilson interval for k out of n, as fractions. */
export function wilson(k: number, n: number): [number, number] {
  if (!n) return [0, 0];
  const z = 1.96;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const mid = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

export type BenchScore = { model: string; k: number; n: number; low: number; high: number; checks: [number, number]; right: [number, number] };

/** How `model` did on `requests`: by requests fully right ("right"), or by checks passed ("checks"). */
export function score(data: BenchData, model: string, requests: { id: string }[], metric: "right" | "checks"): BenchScore {
  let pictures = 0;
  let right = 0;
  let passed = 0;
  let checks = 0;
  for (const q of requests) {
    const c = data.cells[model]?.[q.id];
    if (!c) continue;
    pictures += c[0];
    right += c[1];
    passed += c[2];
    checks += c[3];
  }
  const [k, n] = metric === "right" ? [right, pictures] : [passed, checks];
  const [low, high] = wilson(k, n);
  return { model, k, n, low, high, checks: [passed, checks], right: [right, pictures] };
}
