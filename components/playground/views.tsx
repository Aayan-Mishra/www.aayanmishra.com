"use client";

// The Playground's other pages: Create (what you're making now), Library (everything you've made, kept
// in Supabase: lib/server/library.ts) with the viewer that opens one thing, and Benchmark (how often
// Odyssey Pro and other image models get things right, from the benchmark's latest results: ./bench.tsx).

import Link from "next/link";
import { ArrowUpRight, Check, Clapperboard, Download, ImagePlus, Maximize2, Play, RotateCcw, Sparkles, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Project } from "@/lib/playground-projects";
import type { LibraryItem } from "@/lib/server/library";
import { cn } from "@/lib/utils";
import { benchModel, type BenchData } from "@/lib/bench";
import { BenchCharts, headline } from "./bench";
import { PROOF, byId, type Item } from "./data";
import type { Make, Stage } from "./making";
import { Rate, type Ratings } from "./rate";
import { ReferenceThumbs, type Reference } from "./references";
import { chip } from "./ui";

export function Heading({ title, note, right }: { title: string; note?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {note && <p className="mt-1 text-sm text-muted-foreground">{note}</p>}
      </div>
      {right}
    </div>
  );
}

function Action({
  children,
  primary,
  icon,
  label,
  onClick,
  href,
}: {
  children?: React.ReactNode;
  primary?: boolean;
  icon?: React.ReactNode;
  label?: string;
  onClick?: () => void;
  href?: string;
}) {
  const className = cn(
    "inline-flex h-8 items-center gap-1.5 rounded-full text-xs font-medium transition-colors",
    children ? "px-3.5" : "w-8 justify-center",
    primary ? "bg-foreground text-background hover:opacity-90" : "border border-border text-muted-foreground hover:bg-muted hover:text-foreground",
  );
  if (href)
    return (
      <a href={href} aria-label={label} title={label} className={className}>
        {icon}
        {children}
      </a>
    );
  return (
    <button type="button" onClick={onClick} aria-label={label} title={label} className={className}>
      {icon}
      {children}
    </button>
  );
}

function Tags({ tags }: { tags: string[] }) {
  return (
    <div className="mt-1.5 flex flex-wrap gap-1">
      {tags.map((t) => (
        <span key={t} className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground">
          {t}
        </span>
      ))}
    </div>
  );
}

// --- small helpers ---------------------------------------------------------------------------------

export const megabytes = (bytes: number) => `${bytes < 10 * 1024 * 1024 ? (bytes / 1024 / 1024).toFixed(1) : Math.round(bytes / 1024 / 1024)} MB`;

export function ago(when: string | number) {
  const s = (Date.now() - new Date(when).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(when).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** A video that can still be redrawn at 2K (2560×1440). */
export const canTwoK = (item: LibraryItem) => item.kind === "video" && item.width > 0 && item.width < 2560;

function itemTags(item: LibraryItem, projects?: Project[]) {
  const project = projects?.find((p) => p.id === item.project);
  return [
    ...(project ? [project.name] : []),
    item.kind === "video" ? "video" : "image",
    ...(item.width && item.height ? [`${item.width}×${item.height}`] : []),
    ...(item.kind === "video" && item.seconds ? [`${Math.round(item.seconds)} s · with sound`] : []),
    megabytes(item.bytes),
  ];
}

/** A picture or video from the Library, at its own shape. */
function Media({ item, className, autoPlay }: { item: LibraryItem; className?: string; autoPlay?: boolean }) {
  const style = item.width && item.height ? { aspectRatio: `${item.width} / ${item.height}` } : undefined;
  return item.kind === "video" ? (
    <video src={item.src} controls playsInline autoPlay={autoPlay} preload="metadata" style={style} className={cn("w-full bg-black object-contain", className)} />
  ) : (
    <img src={item.src} alt={item.prompt} style={style} className={cn("w-full object-contain", className)} />
  );
}

// --- Create ----------------------------------------------------------------------------------------

/** the frame at the shape asked for: a square up to 480 px across, a portrait up to 520 px tall */
const SHAPE: Record<Make["aspect"], string> = {
  auto: "aspect-video",
  landscape: "aspect-video",
  square: "aspect-square mx-auto max-w-[480px]",
  portrait: "aspect-[9/16] mx-auto max-w-[292px]",
};

/** About how far along something is, from where it's up to and how long it's been there: it eases
 *  toward the end of each step and never reaches it, since only "done" finishes. */
function progress(stage: Stage, inStage: number, video: boolean) {
  const ease = (from: number, to: number, typicalMs: number) => from + (to - from) * (1 - Math.exp(-inStage / typicalMs));
  switch (stage) {
    case "starting":
    case "waking":
    case "waiting":
      return ease(0.02, 0.08, 20_000);
    case "making":
      return video ? ease(0.08, 0.35, 35_000) : ease(0.08, 0.95, 40_000);
    case "filming":
      return ease(0.35, 0.95, 110_000);
    case "upscaling":
      return ease(0.08, 0.95, 400_000);
  }
}

/** What Create shows while something is being made: its frame at the shape asked for, with light passing
 *  slowly across it, the steps it goes through, and about how far along it is. */
function Making({ make }: { make: Extract<Make, { phase: "making" }> }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // when it reached the step it's on
  const [step, setStep] = useState({ stage: make.stage, at: make.started });
  if (step.stage !== make.stage) {
    // one picked up again was already on its step: about since it started, or for filming a little after
    const on = make.resumed && step.stage === "waiting" ? Math.min(now, make.started + (make.stage === "filming" ? 45_000 : 0)) : now;
    setStep({ stage: make.stage, at: on });
  }

  const video = make.madeKind === "video" || make.kind === "video";
  const first = make.stage === "waking" ? "Waking up" : "In line";
  const steps = make.from ? [first, "Redrawing at 2K"] : video ? [first, "Setting up", "Filming"] : [first, "Drawing"];
  const at = make.stage === "starting" || make.stage === "waking" || make.stage === "waiting" ? 0 : make.stage === "filming" ? 2 : 1;
  const headline = {
    starting: "Starting",
    waking: "Waking up Odyssey Pro",
    waiting: "In line for a GPU",
    making: video ? "Setting up the shot" : make.kind === "auto" && !make.madeKind ? "Getting started" : "Drawing your picture",
    filming: "Filming your video",
    upscaling: "Redrawing it at 2K",
  }[make.stage];
  const done = progress(make.stage, now - step.at, video);
  const typical = make.stage === "waking" ? "it was asleep: a minute or two extra" : make.from ? "2K can take 15 min or more" : video ? "about 5 min" : make.kind === "image" ? "about 1½ min" : "1½ to 5 min";

  return (
    <div className={cn("relative isolate flex w-full flex-col items-center justify-center overflow-hidden bg-foreground/[0.035]", SHAPE[make.aspect])}>
      <div aria-hidden className="making-sweep absolute inset-0 -z-10" />
      <p role="status" className="text-sm font-medium">
        {headline}
      </p>
      <ol className="mt-3 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 px-4 text-xs" aria-label="Steps">
        {steps.map((label, i) => (
          <li key={label} className="flex items-center gap-2">
            {i > 0 && <span aria-hidden className={cn("h-px w-5 sm:w-8", i <= at ? "bg-foreground/40" : "bg-border")} />}
            <span className={cn("flex items-center gap-1.5", i < at ? "text-muted-foreground" : i === at ? "text-foreground" : "text-subtle")} aria-current={i === at ? "step" : undefined}>
              {i < at ? (
                <Check className="size-3" />
              ) : (
                <span className={cn("size-1.5 rounded-full", i === at ? "making-pulse bg-foreground" : "bg-subtle/60")} />
              )}
              {label}
            </span>
          </li>
        ))}
      </ol>
      <div className="absolute inset-x-0 bottom-0 px-4 pb-3">
        <div className="mb-2 flex justify-between font-mono text-[11px] text-subtle tabular-nums">
          <span>{clock(now - make.started)}</span>
          <span>{typical}</span>
        </div>
        <div
          role="progressbar"
          aria-label="About how far along it is"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(done * 100)}
          className="h-0.5 overflow-hidden rounded-full bg-foreground/10"
        >
          <div className="making-bar h-full rounded-full bg-foreground/70" style={{ width: `${done * 100}%` }} />
        </div>
      </div>
    </div>
  );
}

function Entry({ request, when, tags, references, children, actions, after }: { request: string; when: string; tags: string[]; references?: Reference[]; children: React.ReactNode; actions?: React.ReactNode; after?: React.ReactNode }) {
  return (
    <article>
      <div className="flex items-start justify-between gap-4">
        <p className="text-[15px] leading-6">{request}</p>
        <time className="shrink-0 pt-1 font-mono text-[11px] text-subtle">{when}</time>
      </div>
      <Tags tags={tags} />
      {references && references.length > 0 && <ReferenceThumbs references={references} />}
      <div className="mt-3 overflow-hidden rounded-2xl border border-border bg-muted">{children}</div>
      {actions && <div className="mt-3 flex flex-wrap items-center gap-2">{actions}</div>}
      {after}
    </article>
  );
}

export function Create({
  makes,
  pickingUp,
  canLeave,
  projects,
  onRetry,
  onOpen,
  onDelete,
  onTwoK,
  onVideo,
  onRefer,
  rating,
}: {
  makes: Make[];
  /** something from last time is about to show */
  pickingUp: boolean;
  /** whether what's being made is picked up again after leaving */
  canLeave: boolean;
  projects?: Project[];
  onRetry: (key: string) => void;
  onOpen: (item: LibraryItem) => void;
  onDelete: (item: LibraryItem) => void;
  /** redraws a video at 2K; missing while 2K is switched off */
  onTwoK?: (item: LibraryItem) => void;
  /** starts a video from a picture */
  onVideo?: (item: LibraryItem) => void;
  /** uses a picture as a reference */
  onRefer?: (item: LibraryItem) => void;
  /** missing until ratings are set up */
  rating?: Ratings;
}) {
  const busy = makes.filter((m) => m.phase === "making");
  const note = !busy.length
    ? "Everything you make is saved to your Library. Only you can see it."
    : !canLeave
      ? "Keep this page open until it's done: it's saved to your Library when it's finished."
      : busy.some((m) => m.stage === "waking")
        ? "Keep this page open until Odyssey Pro has woken up and started."
        : "You can close this page. Come back within 30 minutes and it's saved to your Library.";
  return (
    <div className="mx-auto max-w-3xl">
      <Heading title="Create" note={note} />
      {makes.length === 0 && pickingUp ? null : makes.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border px-6 py-14 text-center">
          <p className="text-[15px]">Describe a picture or a video below.</p>
          <p className="mt-1 text-sm text-muted-foreground">A picture takes about 1½ minutes, and a five-second video with sound about 5.</p>
        </div>
      ) : (
        <div className="space-y-12">
          {makes.map((m) => {
            const when = ago(m.started);
            const kindTag = m.from ? "2K video" : m.picture ? "video from a picture" : m.kind === "auto" ? "image or video" : m.kind;
            const project = projects?.find((p) => p.id === m.project)?.name;
            const inProject = project ? [project] : [];
            if (m.phase === "making")
              return (
                <Entry key={m.key} request={m.prompt} when={when} references={m.references} tags={[...inProject, m.from || m.picture ? kindTag : (m.madeKind ?? kindTag), ...(m.aspect === "auto" || m.from ? [] : [m.aspect])]}>
                  <Making make={m} />
                </Entry>
              );
            if (m.phase === "error")
              return (
                <Entry
                  key={m.key}
                  request={m.prompt}
                  when={when}
                  references={m.references}
                  tags={[...inProject, kindTag]}
                  actions={
                    m.job || (m.retry && !m.once) ? (
                      <Action icon={<RotateCcw className="size-3.5" />} onClick={() => onRetry(m.key)}>
                        {m.job ? "Check again" : "Try again"}
                      </Action>
                    ) : undefined
                  }
                >
                  <p className="px-5 py-8 text-sm text-muted-foreground">{m.error}</p>
                </Entry>
              );
            const item = m.item;
            return (
              <Entry
                key={m.key}
                request={m.prompt}
                when={when}
                references={m.references}
                tags={itemTags(item, projects)}
                actions={
                  <>
                    <Action primary icon={<Download className="size-3.5" />} href={item.download}>
                      Download
                    </Action>
                    {onTwoK && canTwoK(item) && (
                      <Action icon={<Sparkles className="size-3.5" />} onClick={() => onTwoK(item)}>
                        Make it 2K
                      </Action>
                    )}
                    {onVideo && item.kind === "image" && (
                      <Action icon={<Clapperboard className="size-3.5" />} onClick={() => onVideo(item)}>
                        Make a video from this
                      </Action>
                    )}
                    {onRefer && item.kind === "image" && (
                      <Action icon={<ImagePlus className="size-3.5" />} onClick={() => onRefer(item)}>
                        Use as a reference
                      </Action>
                    )}
                    <Action label="Open" icon={<Maximize2 className="size-3.5" />} onClick={() => onOpen(item)} />
                    <Action label="Delete" icon={<Trash2 className="size-3.5" />} onClick={() => onDelete(item)} />
                    <span className="ml-auto text-xs text-subtle">Saved to your Library</span>
                  </>
                }
                after={rating && <Rate item={item} {...rating} className="mt-3" />}
              >
                <Media item={item} className="max-h-[70vh]" />
              </Entry>
            );
          })}
        </div>
      )}
    </div>
  );
}

// --- Library ---------------------------------------------------------------------------------------

const FILTERS = [
  { id: "all", label: "All" },
  { id: "image", label: "Images" },
  { id: "video", label: "Videos" },
] as const;

export function LibraryTile({ item, onOpen }: { item: LibraryItem; onOpen: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const video = item.kind === "video";
  return (
    <button
      type="button"
      onClick={onOpen}
      onMouseEnter={() => void ref.current?.play().catch(() => {})}
      onMouseLeave={() => {
        const v = ref.current;
        if (v) {
          v.pause();
          v.currentTime = 0;
        }
      }}
      aria-label={`Open: ${item.prompt}`}
      className="group relative aspect-square overflow-hidden rounded-2xl bg-muted text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
    >
      {video ? (
        <video ref={ref} src={item.src} muted loop playsInline preload="metadata" className="size-full object-cover" />
      ) : (
        <img src={item.src} alt="" loading="lazy" className="size-full object-cover transition-transform duration-700 group-hover:scale-[1.02]" />
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/70 to-transparent opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
      <p className="pointer-events-none absolute right-3 bottom-2.5 left-3 line-clamp-2 text-xs leading-4 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
        {item.prompt}
      </p>
      {video && (
        <span className="absolute top-2.5 left-2.5 flex items-center gap-1 rounded-full bg-black/45 px-2 py-0.5 font-mono text-[10px] text-white backdrop-blur-sm">
          <Play className="size-2.5 fill-current" /> {clock((item.seconds || 5) * 1000)}
        </span>
      )}
    </button>
  );
}

export function Library({
  items,
  projects,
  used,
  limit,
  onOpen,
}: {
  items: LibraryItem[] | null;
  projects?: Project[];
  used: number;
  limit: number;
  onOpen: (item: LibraryItem) => void;
}) {
  const [show, setShow] = useState<(typeof FILTERS)[number]["id"]>("all");
  const [inProject, setInProject] = useState("all");
  // the projects something here was made in
  const some = (projects ?? []).filter((p) => items?.some((i) => i.project === p.id));
  const project = some.some((p) => p.id === inProject) ? inProject : "all";
  const shown = (items ?? []).filter((i) => (show === "all" || i.kind === show) && (project === "all" || i.project === project));
  return (
    <div>
      <Heading
        title="Library"
        note={items ? `Everything you've made. Only you can see it. ${megabytes(used)} of ${megabytes(limit)} used.` : undefined}
        right={
          <div className="flex flex-wrap gap-1.5">
            {some.length > 0 && (
              <select
                aria-label="Project"
                value={project}
                onChange={(e) => setInProject(e.target.value)}
                className="h-8 max-w-44 cursor-pointer truncate rounded-full border-r-12 border-transparent bg-muted pl-3.5 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
              >
                <option value="all">All projects</option>
                {some.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={show === f.id}
                onClick={() => setShow(f.id)}
                className={cn("h-8 rounded-full px-3.5 text-sm transition-colors", show === f.id ? "bg-foreground text-background" : "bg-muted text-muted-foreground hover:text-foreground")}
              >
                {f.label}
              </button>
            ))}
          </div>
        }
      />
      {!items ? (
        <p className="rounded-3xl border border-dashed border-border px-6 py-14 text-center text-sm text-muted-foreground">Couldn&apos;t load your Library. Reload the page to try again.</p>
      ) : shown.length === 0 ? (
        <p className="rounded-3xl border border-dashed border-border px-6 py-14 text-center text-sm text-muted-foreground">
          {items.length ? "Nothing like that yet." : "Nothing here yet. What you make is saved here."}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {shown.map((item) => (
            <LibraryTile key={item.id} item={item} onOpen={() => onOpen(item)} />
          ))}
        </div>
      )}
    </div>
  );
}

/** One thing from the Library, big, with what it was and what you can do with it. */
export function Viewer({
  item,
  projects,
  onClose,
  onDelete,
  onTwoK,
  onVideo,
  onRefer,
  rating,
}: {
  item: LibraryItem;
  projects?: Project[];
  onClose: () => void;
  onDelete: (item: LibraryItem) => void;
  onTwoK?: (item: LibraryItem) => void;
  onVideo?: (item: LibraryItem) => void;
  onRefer?: (item: LibraryItem) => void;
  rating?: Ratings;
}) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    close.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={item.prompt} className="fixed inset-0 z-50 flex flex-col bg-background/95 backdrop-blur-sm">
      <div className="flex items-center justify-end p-3">
        <button
          ref={close}
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="flex size-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="size-5" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center px-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <Media item={item} autoPlay className="max-h-full w-auto max-w-full rounded-xl" />
      </div>
      <div className="mx-auto w-full max-w-3xl px-4 pt-4 pb-6">
        <p className="text-[15px] leading-6">{item.prompt}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <Tags tags={[...itemTags(item, projects), ago(item.madeAt)]} />
          <div className="ml-auto flex flex-wrap gap-2 pt-1.5">
            <Action primary icon={<Download className="size-3.5" />} href={item.download}>
              Download
            </Action>
            {onTwoK && canTwoK(item) && (
              <Action icon={<Sparkles className="size-3.5" />} onClick={() => onTwoK(item)}>
                Make it 2K
              </Action>
            )}
            {onVideo && item.kind === "image" && (
              <Action icon={<Clapperboard className="size-3.5" />} onClick={() => onVideo(item)}>
                Make a video from this
              </Action>
            )}
            {onRefer && item.kind === "image" && (
              <Action icon={<ImagePlus className="size-3.5" />} onClick={() => onRefer(item)}>
                Use as a reference
              </Action>
            )}
            <Action icon={<Trash2 className="size-3.5" />} onClick={() => onDelete(item)}>
              Delete
            </Action>
          </div>
        </div>
        {rating && <Rate item={item} {...rating} className="mt-4" />}
      </div>
    </div>
  );
}

function Shot({ item, label, got }: { item: Item; label: string; got: string[] }) {
  return (
    <figure>
      <figcaption className="mb-1.5 font-mono text-[11px] text-subtle">{label}</figcaption>
      <div className="relative aspect-[4/5] overflow-hidden rounded-2xl border border-border bg-muted">
        <img src={item.src} alt={item.request} className="size-full object-cover" />
        <div className="absolute top-2.5 left-2.5 flex flex-col items-start gap-1">
          {got.map((g) => (
            <span key={g} className="flex items-center gap-1 rounded-md bg-background/90 px-1.5 py-0.5 font-mono text-[11px] backdrop-blur-sm">
              <Check className="size-3 text-emerald-500" aria-label="Got right:" /> {g}
            </span>
          ))}
        </div>
      </div>
      <p className="mt-2 line-clamp-2 text-xs leading-4 text-muted-foreground">{item.request}</p>
    </figure>
  );
}

export function Benchmark({ data }: { data: BenchData }) {
  const [tab, setTab] = useState(0);
  const { ours, best } = headline(data);
  const updated = data.updated
    ? new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "Australia/Sydney" }).format(new Date(data.updated))
    : null;
  const others = data.models.length - 1;
  return (
    <div>
      <section className="rounded-3xl border border-border p-7 sm:p-10">
        <p className="font-mono text-[11px] tracking-[0.25em] text-subtle">ODYSSEY PRO · BENCHMARK</p>
        <div className="mt-3 grid gap-8 lg:grid-cols-[1.2fr_1fr] lg:items-end">
          <div>
            <h1 className="text-3xl leading-tight font-semibold tracking-tight sm:text-[40px]">It does what you asked.</h1>
            <p className="mt-3 max-w-lg text-[15px] leading-6 text-muted-foreground">
              Requests with exact words, counts, colours and positions, given word for word to Odyssey Pro
              {others > 0 ? ` and ${others} other image ${others === 1 ? "model" : "models"}` : ""}. Every picture is checked against every part of what
              was asked.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
              <Link href="/blog/odyssey-pro-benchmark" className={cn(chip, "w-fit")}>
                Read the benchmark <ArrowUpRight className="size-3.5" />
              </Link>
              {updated && (
                <span className="text-xs text-subtle">
                  Updated {updated} · {data.pictures} pictures checked
                </span>
              )}
            </div>
          </div>
          {ours && ours.n > 0 && (
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-muted p-5">
                <p className="text-4xl font-semibold tracking-tight tabular-nums">
                  {ours.k}
                  <span className="text-xl text-subtle">/{ours.n}</span>
                </p>
                <p className="mt-1 text-sm text-muted-foreground">fully right with Odyssey Pro</p>
              </div>
              {best && (
                <div className="rounded-2xl border border-border p-5">
                  <p className="text-4xl font-semibold tracking-tight text-muted-foreground tabular-nums">
                    {best.k}
                    <span className="text-xl text-subtle">/{best.n}</span>
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">with the next best, {benchModel(best.model)?.name}</p>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      <BenchCharts data={data} />

      <section className="mt-6 rounded-3xl border border-border p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold tracking-tight">Odyssey Pro&apos;s pictures</h2>
          <div role="tablist" aria-label="Examples" className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
            {PROOF.map((p, i) => (
              <button
                key={p.tab}
                type="button"
                role="tab"
                aria-selected={tab === i}
                onClick={() => setTab(i)}
                className={cn("h-8 shrink-0 rounded-full px-3.5 text-sm transition-colors", tab === i ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground")}
              >
                {p.tab}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-5 grid grid-cols-3 gap-3">
          {PROOF[tab].shots.map((s) => (
            <Shot key={s.id} item={byId(s.id)} label={s.label} got={s.got} />
          ))}
        </div>
      </section>

      <section className="mt-6 px-1 pb-2 text-xs leading-5 text-muted-foreground">
        <h2 className="font-semibold text-foreground">How it&apos;s checked</h2>
        <ul className="mt-2 max-w-3xl list-disc space-y-1 pl-4">
          <li>Every model is given the same requests, word for word, with the same seed.</li>
          <li>
            Each picture is checked against every part of its request: the exact words, how many, which colour and where. A request
            counts as fully right only if every check passes.
          </li>
          <li>
            The checks are automatic.{" "}
            {data.byEye > 0
              ? `A person looked at the pictures too, and changed ${data.byEye} ${data.byEye === 1 ? "result" : "results"} where the checks got it wrong (marked with an eye).`
              : ""}
          </li>
          <li>
            The thin lines on the bars show where the real figure likely sits. With a few dozen requests, a gap of one or two
            isn&apos;t a real difference.
          </li>
        </ul>
      </section>
    </div>
  );
}
