"use client";

// The Benchmark page's charts, drawn from the benchmark's latest results (lib/server/bench.ts), which it
// sends after each run. Pick which models to show and which kind of request: every chart then scores the
// models on the requests they've all made, so they're compared on exactly the same ones. Odyssey Pro is
// blue and the others grey, so colour only says "ours or not"; names and logos say which is which.

import { Check, Eye, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  BENCH_KINDS,
  BENCH_MODELS,
  benchModel,
  score,
  sharedRequests,
  type BenchData,
  type BenchKind,
  type BenchScore,
} from "@/lib/bench";
import { MARK_PATH } from "@/lib/mark-path";
import { cn } from "@/lib/utils";

type Metric = "right" | "checks";

const OURS = "bg-[#257de0] dark:bg-[#338ced]";
const THEIRS = "bg-[#a3a3a3] dark:bg-[#7d7d86]";
// how much of its tile each logo fills: MiniMax's is a filled square, the others need room round them
const LOGO_FILL: Record<string, string> = {
  "/images/bench/minimax.png": "size-[76%] rounded-[22%]",
  "/images/bench/bfl.png": "size-[72%]",
  "/images/bench/krea.png": "size-[62%]",
};

const rate = (s: BenchScore) => (s.n ? s.k / s.n : 0);
const pct = (x: number) => `${Math.round(x * 100)}%`;
const order = (id: string) => BENCH_MODELS.findIndex((m) => m.id === id);
const nameOf = (id: string) => benchModel(id)?.name ?? id;
const isOurs = (id: string) => !!benchModel(id)?.ours;

/** The words for "of these, how many": requests fully right, or checks passed. */
const unit = (metric: Metric, n: number) => (metric === "right" ? (n === 1 ? "request" : "requests") : n === 1 ? "check" : "checks");

export function ModelLogo({ id, className }: { id: string; className?: string }) {
  const logo = benchModel(id)?.logo;
  return (
    <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg border border-[#e2e2e2] bg-white", className)} aria-hidden>
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logo} alt="" className={cn("object-contain", LOGO_FILL[logo] ?? "size-[70%]")} />
      ) : (
        <svg viewBox="0 0 24 24" className="size-[80%]">
          <path d={MARK_PATH} fillRule="evenodd" fill="#18181b" />
        </svg>
      )}
    </span>
  );
}

/** Odyssey Pro's score and the best of the rest, on the requests every model has made. */
export function headline(data: BenchData) {
  const requests = sharedRequests(data, data.models);
  const scores = data.models.map((m) => score(data, m, requests, "right"));
  const ours = scores.find((s) => isOurs(s.model)) ?? null;
  const best = scores.filter((s) => !isOurs(s.model)).sort((a, b) => rate(b) - rate(a) || order(a.model) - order(b.model))[0] ?? null;
  return { ours, best, n: requests.length };
}

function Tip({
  s,
  data,
  metric,
  align,
  bottom,
}: {
  s: BenchScore;
  data: BenchData;
  metric: Metric;
  align: "left" | "right" | "center";
  /** how far up it sits: above the bar's top, unless given */
  bottom?: string;
}) {
  const mp = data.megapixels[s.model];
  const sec = data.seconds[s.model];
  return (
    <div
      role="tooltip"
      className={cn(
        "pointer-events-none absolute z-20 w-56 rounded-xl border border-border bg-background p-3 text-left text-xs shadow-lg",
        align === "left" ? "left-0" : align === "right" ? "right-0" : "left-1/2 -translate-x-1/2",
      )}
      style={{ bottom: bottom ?? `calc(${Math.max(s.high, rate(s)) * 100}% + 26px)` }}
    >
      <p className="font-semibold text-foreground">{nameOf(s.model)}</p>
      <p className="mt-1 text-foreground tabular-nums">
        {s.k} of {s.n} {unit(metric, s.n)} {metric === "right" ? "fully right" : "passed"} ({pct(rate(s))})
      </p>
      <p className="mt-0.5 text-muted-foreground tabular-nums">
        Likely between {pct(s.low)} and {pct(s.high)}
      </p>
      <p className="mt-2 text-muted-foreground tabular-nums">
        {metric === "right" ? `Checks passed: ${s.checks[0]} of ${s.checks[1]}` : `Requests fully right: ${s.right[0]} of ${s.right[1]}`}
      </p>
      {(mp || sec) && (
        <p className="mt-0.5 text-muted-foreground tabular-nums">
          {[mp ? `${mp >= 2 ? Math.round(mp) : "about 1"} MP` : null, sec ? `${Math.round(sec)} s a picture` : null].filter(Boolean).join(" · ")}
        </p>
      )}
    </div>
  );
}

/** Shows a tooltip while a mouse is over it, or after a tap or focus. */
function useActive() {
  const [active, setActive] = useState<string | null>(null);
  const props = (id: string) => ({
    onPointerEnter: (e: React.PointerEvent) => e.pointerType === "mouse" && setActive(id),
    onPointerLeave: (e: React.PointerEvent) => e.pointerType === "mouse" && setActive((a) => (a === id ? null : a)),
    onClick: () => setActive(id),
    onFocus: () => setActive(id),
    onBlur: () => setActive((a) => (a === id ? null : a)),
  });
  return [active, props] as const;
}

const PLOT = 220;
const TICKS = [0, 0.25, 0.5, 0.75, 1];

function Bars({ scores, data, metric }: { scores: BenchScore[]; data: BenchData; metric: Metric }) {
  const [active, on] = useActive();
  return (
    <div className="mt-8 flex">
      <div className="relative w-9 shrink-0" style={{ height: PLOT }} aria-hidden>
        {TICKS.map((t) => (
          <span key={t} className="absolute right-2 translate-y-1/2 font-mono text-[10px] text-subtle tabular-nums" style={{ bottom: `${t * 100}%` }}>
            {t * 100}%
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div className="relative" style={{ height: PLOT }}>
          {TICKS.map((t) => (
            <div
              key={t}
              aria-hidden
              className={cn("absolute inset-x-0 border-t", t === 0 ? "border-border-strong" : "border-dashed border-border")}
              style={{ bottom: `${t * 100}%` }}
            />
          ))}
          <div className="absolute inset-0 flex">
            {scores.map((s, i) => {
              const ours = isOurs(s.model);
              const r = rate(s);
              const dim = active && active !== s.model;
              return (
                <button
                  key={s.model}
                  type="button"
                  {...on(s.model)}
                  aria-label={`${nameOf(s.model)}: ${s.k} of ${s.n} ${unit(metric, s.n)} ${metric === "right" ? "fully right" : "passed"}, ${pct(r)}; likely between ${pct(s.low)} and ${pct(s.high)}`}
                  className="group relative h-full min-w-0 flex-1 cursor-default rounded-md outline-none focus-visible:ring-2 focus-visible:ring-border-strong"
                >
                  <span
                    className={cn(
                      "absolute bottom-0 left-1/2 w-[min(44px,60%)] -translate-x-1/2 rounded-t-[4px] transition-[height,opacity] duration-500 ease-out motion-reduce:transition-none",
                      ours ? OURS : THEIRS,
                      dim && "opacity-45",
                    )}
                    style={{ height: `${r * 100}%` }}
                  />
                  {/* where the real figure likely sits (95%) */}
                  <span
                    aria-hidden
                    className="absolute left-1/2 w-2 -translate-x-1/2 border-y border-foreground/50 transition-[bottom,height] duration-500 ease-out motion-reduce:transition-none"
                    style={{ bottom: `${s.low * 100}%`, height: `${(s.high - s.low) * 100}%` }}
                  >
                    <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-foreground/50" />
                  </span>
                  <span
                    aria-hidden
                    className={cn(
                      "absolute left-1/2 -translate-x-1/2 font-mono text-[11px] tabular-nums transition-[bottom] duration-500 ease-out motion-reduce:transition-none",
                      ours ? "font-semibold text-foreground" : "text-muted-foreground",
                    )}
                    style={{ bottom: `calc(${Math.max(s.high, r) * 100}% + 4px)` }}
                  >
                    {pct(r)}
                  </span>
                  {active === s.model && (
                    <Tip s={s} data={data} metric={metric} align={i === 0 ? "left" : i === scores.length - 1 ? "right" : "center"} />
                  )}
                </button>
              );
            })}
          </div>
        </div>
        <div className="mt-3 flex" aria-hidden>
          {scores.map((s) => {
            const m = benchModel(s.model);
            return (
              <div key={s.model} className="flex min-w-0 flex-1 flex-col items-center gap-1.5 px-0.5 text-center">
                <ModelLogo id={s.model} />
                <p className={cn("text-[10px] leading-tight whitespace-nowrap sm:text-[11px]", m?.ours ? "font-medium text-foreground" : "text-muted-foreground")}>
                  {m?.lines[0]}
                  <br />
                  {m?.lines[1]}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Kinds({
  data,
  shown,
  metric,
  kind,
  onKind,
}: {
  data: BenchData;
  shown: string[];
  metric: Metric;
  kind: BenchKind | null;
  onKind: (k: BenchKind | null) => void;
}) {
  const rows = BENCH_KINDS.map((k) => ({ ...k, requests: sharedRequests(data, shown, k.id) })).filter((k) => k.requests.length);
  return (
    <section className="rounded-3xl border border-border p-5 sm:p-6">
      <h2 className="text-sm font-semibold tracking-tight">By kind of request</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        {metric === "right" ? "Requests fully right" : "Checks passed"} · Pick a kind to see it on every chart
      </p>
      <div className="mt-4 overflow-x-auto [scrollbar-width:thin]">
        <table className="w-full min-w-[22rem] border-separate border-spacing-1 text-xs">
          <thead>
            <tr>
              <th className="w-28" />
              {shown.map((m) => (
                <th key={m} scope="col" className="pb-1 font-normal">
                  <span className="sr-only">{nameOf(m)}</span>
                  <span title={nameOf(m)} className="flex justify-center">
                    <ModelLogo id={m} className="size-7" />
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((k) => {
              const on = kind === k.id;
              return (
                <tr key={k.id}>
                  <th scope="row" className="text-left font-normal">
                    <button
                      type="button"
                      aria-pressed={on}
                      onClick={() => onKind(on ? null : k.id)}
                      className={cn(
                        "w-full rounded-lg px-2 py-1.5 text-left transition-colors",
                        on ? "bg-foreground text-background" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                      )}
                    >
                      {k.label}
                    </button>
                  </th>
                  {shown.map((m) => {
                    const s = score(data, m, k.requests, metric);
                    const r = rate(s);
                    return (
                      <td
                        key={m}
                        title={`${nameOf(m)} · ${k.label}: ${s.k} of ${s.n} (${pct(r)})`}
                        className={cn("rounded-lg py-1.5 text-center font-mono tabular-nums", on && "ring-1 ring-border-strong")}
                        style={{ background: `color-mix(in oklab, var(--foreground) ${Math.round(3 + r * 17)}%, transparent)` }}
                      >
                        {s.k}/{s.n}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

type Side = "right" | "left" | "above" | "below";
const LABEL_H = 14;
const GAP = 12; // from a point's middle to its name

/** Where each point's name goes: beside it if there's room, or else above or below it, so no name covers
 *  another name or point. Sizes are in pixels, from the plot's top left; names are about 6.3px a letter. */
function placeNames(points: { id: string; px: number; py: number; name: string }[], width: number, height: number) {
  const taken = points.map((p) => [p.px - 7, p.py - 7, p.px + 7, p.py + 7]);
  const out: Record<string, Side> = {};
  for (const p of [...points].sort((a, b) => a.px - b.px)) {
    const w = p.name.length * 6.3 + 2;
    const h = LABEL_H / 2;
    const tries: [Side, number[]][] = [
      ["right", [p.px + GAP, p.py - h, p.px + GAP + w, p.py + h]],
      ["left", [p.px - GAP - w, p.py - h, p.px - GAP, p.py + h]],
      ["above", [p.px - w / 2, p.py - GAP - LABEL_H, p.px + w / 2, p.py - GAP]],
      ["below", [p.px - w / 2, p.py + GAP, p.px + w / 2, p.py + GAP + LABEL_H]],
    ];
    const free = ([l, t, r, b]: number[]) =>
      l >= 0 && r <= width && t >= -6 && b <= height + 6 && !taken.some(([L, T, R, B]) => l < R && r > L && t < B && b > T);
    const [side, box] = tries.find(([, b]) => free(b)) ?? tries[2];
    out[p.id] = side;
    taken.push(box);
  }
  return out;
}

const NAME_AT: Record<Side, string> = {
  right: "left-full top-1/2 -translate-y-1/2",
  left: "right-full top-1/2 -translate-y-1/2",
  above: "bottom-full left-1/2 -translate-x-1/2",
  below: "top-full left-1/2 -translate-x-1/2",
};

/** The element's width in pixels, kept current as it resizes. */
function useWidth(fallback: number) {
  const [width, setWidth] = useState(fallback);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const seen = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [ref, width] as const;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

function Speed({ scores, data, metric }: { scores: BenchScore[]; data: BenchData; metric: Metric }) {
  const [active, on] = useActive();
  const [plot, width] = useWidth(480);
  const points = scores.filter((s) => data.seconds[s.model] && s.n).map((s) => ({ s, x: data.seconds[s.model] as number, y: rate(s) }));
  if (points.length < 2) return null;
  const xMax = Math.max(10, Math.ceil((Math.max(...points.map((p) => p.x)) * 1.15) / 10) * 10);
  const yMin = Math.max(0, Math.floor((Math.min(...points.map((p) => p.y)) * 100 - 8) / 10) / 10);
  const step = 1 - yMin > 0.5 ? 0.25 : 0.1;
  const yTicks = Array.from({ length: Math.round((1 - yMin) / step) + 1 }, (_, i) => +(yMin + i * step).toFixed(2));
  const xStep = xMax > 60 ? 20 : 10;
  const xTicks = Array.from({ length: Math.floor(xMax / xStep) + 1 }, (_, i) => i * xStep);
  const X = (x: number) => (x / xMax) * 100;
  const Y = (y: number) => ((y - yMin) / (1 - yMin)) * 100;
  const xMid = median(points.map((p) => p.x));
  const yMid = median(points.map((p) => p.y));
  const sides = placeNames(
    points.map((p) => ({ id: p.s.model, px: (X(p.x) / 100) * width, py: PLOT - (Y(p.y) / 100) * PLOT, name: nameOf(p.s.model) })),
    width,
    PLOT,
  );
  // sizes, so the time is read fairly: a big picture takes longer
  const big = points.filter((p) => (data.megapixels[p.s.model] ?? 0) >= 2).map((p) => nameOf(p.s.model));
  const most = Math.round(Math.max(...points.map((p) => data.megapixels[p.s.model] ?? 0)));
  const sizes =
    big.length && big.length < points.length
      ? `${big.join(" and ")} ${big.length === 1 ? "makes" : "make"} ${most} MP pictures, the others about 1 MP`
      : "";
  return (
    <section className="rounded-3xl border border-border p-5 sm:p-6">
      <h2 className="text-sm font-semibold tracking-tight">{metric === "right" ? "Fully right" : "Checks passed"} vs. time per picture</h2>
      <p className="mt-1 text-xs text-muted-foreground">Middle time from asking to getting the picture · Up and to the left is better</p>
      <div className="mt-6 flex">
        <div className="relative w-9 shrink-0" style={{ height: PLOT }} aria-hidden>
          {yTicks.map((t) => (
            <span key={t} className="absolute right-2 translate-y-1/2 font-mono text-[10px] text-subtle tabular-nums" style={{ bottom: `${Y(t)}%` }}>
              {Math.round(t * 100)}%
            </span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div ref={plot} className="relative" style={{ height: PLOT }}>
            <div
              aria-hidden
              className="absolute top-0 left-0 rounded-br-lg bg-muted"
              style={{ width: `${X(xMid)}%`, height: `${100 - Y(yMid)}%` }}
            >
              <span className="absolute top-1.5 left-2 text-[10px] text-subtle">Faster and more often right</span>
            </div>
            {yTicks.map((t) => (
              <div
                key={t}
                aria-hidden
                className={cn("absolute inset-x-0 border-t", t === yMin ? "border-border-strong" : "border-dashed border-border")}
                style={{ bottom: `${Y(t)}%` }}
              />
            ))}
            {points.map(({ s, x, y }) => {
              const ours = isOurs(s.model);
              return (
                <button
                  key={s.model}
                  type="button"
                  {...on(s.model)}
                  aria-label={`${nameOf(s.model)}: ${pct(y)}, ${Math.round(x)} seconds a picture`}
                  className="absolute size-6 -translate-x-1/2 translate-y-1/2 cursor-default rounded-full outline-none focus-visible:ring-2 focus-visible:ring-border-strong"
                  style={{ left: `${X(x)}%`, bottom: `${Y(y)}%` }}
                >
                  <span
                    className={cn(
                      "absolute top-1/2 left-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-background transition-opacity",
                      ours ? OURS : THEIRS,
                      active && active !== s.model && "opacity-45",
                    )}
                  />
                  <span
                    aria-hidden
                    className={cn(
                      "absolute text-[11px] leading-[14px] whitespace-nowrap",
                      NAME_AT[sides[s.model] ?? "right"],
                      ours ? "font-medium text-foreground" : "text-muted-foreground",
                    )}
                  >
                    {nameOf(s.model)}
                  </span>
                  {active === s.model && (
                    <Tip s={s} data={data} metric={metric} align={X(x) < 30 ? "left" : X(x) > 70 ? "right" : "center"} bottom="calc(100% + 6px)" />
                  )}
                </button>
              );
            })}
          </div>
          <div className="relative mt-1.5 h-4" aria-hidden>
            {xTicks.map((t) => (
              <span key={t} className="absolute -translate-x-1/2 font-mono text-[10px] text-subtle tabular-nums" style={{ left: `${X(t)}%` }}>
                {t}s
              </span>
            ))}
          </div>
        </div>
      </div>
      {sizes && <p className="mt-4 text-xs leading-5 text-muted-foreground">Sizes differ: {sizes}.</p>}
    </section>
  );
}

function Requests({ data, shown, kind }: { data: BenchData; shown: string[]; kind: BenchKind | null }) {
  const [all, setAll] = useState(false);
  const list = data.requests.filter((q) => !kind || q.kind === kind);
  const rows = all ? list : list.slice(0, 8);
  const label = (k: string) => BENCH_KINDS.find((x) => x.id === k)?.label ?? k;
  return (
    <section className="rounded-3xl border border-border p-5 sm:p-6">
      <h2 className="text-sm font-semibold tracking-tight">Every request</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        What was asked for, word for word, and which models got all of it right
      </p>
      <div className="mt-4 overflow-x-auto [scrollbar-width:thin]">
        <table className="w-full min-w-[34rem] text-xs">
          <thead>
            <tr className="border-b border-border text-left text-muted-foreground">
              <th scope="col" className="pb-2 font-normal">
                Request
              </th>
              {shown.map((m) => (
                <th key={m} scope="col" className="w-14 pb-2 font-normal">
                  <span className="sr-only">{nameOf(m)}</span>
                  <span title={nameOf(m)} className="flex justify-center">
                    <ModelLogo id={m} className="size-6 rounded-md" />
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((q) => (
              <tr key={q.id} className="border-b border-border last:border-0">
                <td className="py-2.5 pr-3">
                  <p className="leading-5 text-foreground">{q.prompt}</p>
                  <p className="font-mono text-[10px] text-subtle">{label(q.kind)}</p>
                </td>
                {shown.map((m) => {
                  const c = data.cells[m]?.[q.id];
                  return (
                    <td key={m} className="text-center">
                      {!c ? (
                        <span className="text-subtle" title="Not made yet">
                          –<span className="sr-only">{nameOf(m)}: not made yet</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5">
                          {c[0] > 1 ? (
                            <span className="font-mono tabular-nums">
                              {c[1]}/{c[0]}
                              <span className="sr-only"> fully right, {nameOf(m)}</span>
                            </span>
                          ) : c[1] ? (
                            <Check className="size-4 text-emerald-600 dark:text-emerald-400" aria-label={`${nameOf(m)}: fully right`} />
                          ) : (
                            <X className="size-4 text-rose-600 dark:text-rose-400" aria-label={`${nameOf(m)}: not fully right`} />
                          )}
                          {c[4] > 0 && (
                            <span title="A person looked at this picture and changed what the automatic checks said">
                              <Eye className="size-3 text-subtle" aria-label="changed by eye" />
                            </span>
                          )}
                        </span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.length > 8 && (
        <button type="button" onClick={() => setAll((a) => !a)} className="mt-3 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          {all ? "Show fewer" : `Show all ${list.length}`}
        </button>
      )}
    </section>
  );
}

export function BenchCharts({ data }: { data: BenchData }) {
  const [shown, setShown] = useState<string[]>(data.models);
  const [kind, setKind] = useState<BenchKind | null>(null);
  const [metric, setMetric] = useState<Metric>("right");
  const requests = useMemo(() => sharedRequests(data, shown, kind), [data, shown, kind]);
  const scores = useMemo(
    () =>
      shown
        .map((m) => score(data, m, requests, metric))
        .sort((a, b) => rate(b) - rate(a) || Number(isOurs(b.model)) - Number(isOurs(a.model)) || order(a.model) - order(b.model)),
    [data, shown, requests, metric],
  );
  const toggle = (id: string) =>
    setShown((s) => (s.includes(id) ? (s.length > 2 ? s.filter((m) => m !== id) : s) : [...s, id].sort((a, b) => order(a) - order(b))));
  const kindLabel = kind ? BENCH_KINDS.find((k) => k.id === kind)?.label : null;

  return (
    <div className="mt-6 space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div role="group" aria-label="Kind of request" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 [scrollbar-width:none]">
          {[{ id: null, label: "All kinds" }, ...BENCH_KINDS].map((k) => (
            <button
              key={k.id ?? "all"}
              type="button"
              aria-pressed={kind === k.id}
              onClick={() => setKind(k.id as BenchKind | null)}
              className={cn(
                "h-8 shrink-0 rounded-full px-3.5 text-sm transition-colors",
                kind === k.id ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {k.label}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Models to show" className="flex flex-wrap gap-1.5">
          {data.models.map((m) => {
            const on = shown.includes(m);
            return (
              <button
                key={m}
                type="button"
                aria-pressed={on}
                disabled={on && shown.length <= 2}
                title={on && shown.length <= 2 ? "At least two models stay on the charts" : undefined}
                onClick={() => toggle(m)}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-full border pr-3 pl-1 text-xs transition-colors disabled:cursor-not-allowed",
                  on ? "border-border-strong text-foreground" : "border-border text-subtle hover:text-muted-foreground",
                )}
              >
                <ModelLogo id={m} className={cn("size-6 rounded-full", !on && "opacity-40 grayscale")} />
                {nameOf(m)}
              </button>
            );
          })}
        </div>
      </div>

      <section className="rounded-3xl border border-border p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold tracking-tight">{metric === "right" ? "Requests fully right" : "Checks passed"}</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              {requests.length
                ? `${kindLabel ? `${kindLabel} · ` : ""}${requests.length} ${requests.length === 1 ? "request" : "requests"} every model shown has made · Higher is better`
                : "No request of this kind has been made by every model shown yet"}
            </p>
          </div>
          <div role="tablist" aria-label="Measure" className="flex rounded-full bg-muted p-0.5">
            {(
              [
                ["right", "Fully right"],
                ["checks", "Checks passed"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={metric === id}
                onClick={() => setMetric(id)}
                className={cn(
                  "h-7 rounded-full px-3 text-xs transition-colors",
                  metric === id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {requests.length > 0 && <Bars scores={scores} data={data} metric={metric} />}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Kinds data={data} shown={shown} metric={metric} kind={kind} onKind={setKind} />
        {requests.length > 0 && <Speed scores={scores} data={data} metric={metric} />}
      </div>

      <Requests data={data} shown={shown} kind={kind} />
    </div>
  );
}
