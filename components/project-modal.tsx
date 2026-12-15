"use client";

// The popup a project card opens: its launch video and pictures across the top, Bloom's summary, what
// it's for and what it solves, and the stack behind it down the side.

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, Link2, Play, RotateCcw, X } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { siHuggingface, siKaggle, siMeta, siOllama, siPypi, siQwen, siUltralytics } from "simple-icons";
import { profile, projects, type Project } from "@/lib/portfolio";
import { projectDetails, type GalleryImage, type MadeImage, type ProjectVideo, type StackItem } from "@/lib/project-details";
import { skillIcons, type SkillIcon } from "@/lib/skill-icons";
import { cn } from "@/lib/utils";
import { ImageViewer, viewingPicture } from "./ui/image-viewer";
import { Mark, type MarkState } from "./ui/mark";
import { ease } from "./ui/primitives";

/* ---------- opening it from anywhere ---------- */

type Opener = (slug: string) => void;
const ProjectModalContext = createContext<Opener | null>(null);

/**
 * Hosts the popup for everything inside it. `onAsk` sends a question to Bloom; `initialSlug` opens a
 * project's popup straight away (its own page, /projects/[slug]).
 */
export function ProjectModalProvider({
  onAsk,
  initialSlug,
  children,
}: {
  onAsk?: (prompt: string) => void;
  initialSlug?: string;
  children: ReactNode;
}) {
  const [slug, setSlug] = useState<string | null>(initialSlug ?? null);
  const close = useCallback(() => setSlug(null), []);

  // The address bar (and the tab's title) follow the popup, so it can be copied and shared:
  // /projects/athena while Athena's popup is open, back to / once it closes. It replaces the address
  // rather than adding to the history, so Back still leaves the page as it did before.
  useEffect(() => {
    const here = window.location.pathname;
    const want = slug ? `/projects/${slug}` : here.startsWith("/projects/") ? "/" : here;
    if (want === here) return;
    window.history.replaceState(null, "", want + window.location.search);
    const open = slug ? projects.find((p) => p.slug === slug) : undefined;
    document.title = open ? `${open.name} — ${profile.name}` : `${profile.name} — ${profile.role}`;
  }, [slug]);
  const project = slug ? projects.find((p) => p.slug === slug) : undefined;
  return (
    <ProjectModalContext.Provider value={setSlug}>
      {children}
      <ProjectModal
        project={project}
        onClose={close}
        onAsk={
          onAsk &&
          ((prompt) => {
            close();
            onAsk(prompt);
          })
        }
      />
    </ProjectModalContext.Provider>
  );
}

/**
 * Makes a whole card open the project's popup: an invisible button stretched over the card (which needs
 * `relative`), above its picture. Links and buttons in the card sit above it with `relative z-10`, so they
 * still work.
 */
/** Opens a project's popup by slug (null outside the popup's provider). */
export const useProjectOpener = () => useContext(ProjectModalContext);

export function ProjectOpener({ p, className }: { p: Project; className?: string }) {
  const open = useContext(ProjectModalContext);
  const down = useRef<{ x: number; y: number } | null>(null);
  if (!open || !projectDetails[p.slug]) return null;
  return (
    <button
      type="button"
      aria-label={`More about ${p.name}`}
      // a swipe through a carousel shouldn't open the card it started on
      onPointerDown={(e) => (down.current = { x: e.clientX, y: e.clientY })}
      onClick={(e) => {
        const d = down.current;
        down.current = null;
        if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8) return;
        open(p.slug);
      }}
      className={cn(
        "absolute inset-0 z-[1] cursor-pointer rounded-[inherit] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground/60",
        className,
      )}
    />
  );
}

/* ---------- logos for the stack ---------- */

const si = (icon: { path: string; hex: string }): SkillIcon => ({ kind: "svg", path: icon.path, viewBox: "0 0 24 24", hex: icon.hex });

const stackIcons: Record<string, SkillIcon> = {
  ...skillIcons,
  "Hugging Face": si(siHuggingface),
  Kaggle: si(siKaggle),
  Meta: si(siMeta),
  Ollama: si(siOllama),
  PyPI: si(siPypi),
  Qwen: si(siQwen),
  Ultralytics: si(siUltralytics),
};

function StackLogo({ item }: { item: StackItem }) {
  const icon = stackIcons[item.icon ?? item.name];
  if (icon?.kind === "svg") {
    return (
      <svg viewBox={icon.viewBox} fill="currentColor" aria-hidden className="size-4">
        <path d={icon.path} fillRule={icon.fillRule} />
      </svg>
    );
  }
  // no logo: its initial, so the column still lines up
  return (
    <span aria-hidden className="text-[13px] font-semibold">
      {item.name[0]}
    </span>
  );
}

/* ---------- the video and pictures ---------- */

type Slide =
  | ({ kind: "video" } & ProjectVideo)
  | ({ kind: "image"; caption?: boolean } & GalleryImage);

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

/**
 * The project's launch video: its poster until someone presses Watch, then it plays with sound. The
 * button sits in a corner so it never covers what the poster says.
 */
function VideoSlide({ name, video, active }: { name: string; video: ProjectVideo; active: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"idle" | "playing" | "paused" | "ended">("idle");
  const [length, setLength] = useState<number | null>(null);

  // swiping to another picture pauses it
  useEffect(() => {
    if (!active) ref.current?.pause();
  }, [active]);

  const play = () => {
    const v = ref.current;
    if (!v) return;
    if (v.ended) v.currentTime = 0;
    void v.play();
  };
  const waiting = state === "idle" || state === "ended";

  return (
    <div className="relative size-full bg-[#09090b]">
      <video
        ref={ref}
        src={video.src}
        poster={video.poster}
        preload="metadata"
        playsInline
        controls={!waiting}
        aria-label={`${name} video`}
        onLoadedMetadata={(e) => setLength(e.currentTarget.duration)}
        onPlay={() => setState("playing")}
        onPause={(e) => !e.currentTarget.ended && setState("paused")}
        onEnded={() => setState("ended")}
        className="size-full object-contain"
      />
      {waiting && (
        <button
          type="button"
          onClick={play}
          aria-label={`${state === "ended" ? "Replay" : "Play"} the ${name} video, with sound`}
          className="group/play absolute inset-0 cursor-pointer"
        >
          <span className="absolute bottom-4 left-4 inline-flex items-center gap-2 rounded-full bg-white/90 py-2 pr-3.5 pl-3 text-[13px] font-medium text-black shadow-lg backdrop-blur transition group-hover/play:scale-[1.03] group-hover/play:bg-white">
            {state === "ended" ? <RotateCcw className="size-3.5" /> : <Play className="size-3.5 fill-current" />}
            {state === "ended" ? "Replay" : "Watch"}
            {length && <span className="text-black/45 tabular-nums">{clock(length)}</span>}
          </span>
        </button>
      )}
    </div>
  );
}

function Gallery({ name, slides }: { name: string; slides: Slide[] }) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const many = slides.length > 1;

  const go = useCallback((i: number) => {
    const el = track.current;
    if (!el) return;
    const n = el.children.length;
    const next = (i + n) % n;
    el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
  }, []);

  // the arrow keys flip through the slides while the popup is open (but seek, in the video's own controls)
  useEffect(() => {
    if (!many) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLVideoElement || viewingPicture()) return;
      if (e.key === "ArrowRight") go(index + 1);
      if (e.key === "ArrowLeft") go(index - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [many, index, go]);

  return (
    <div className="group/gallery relative h-[clamp(200px,40dvh,440px)] shrink-0 bg-black">
      <div
        ref={track}
        onScroll={(e) => {
          const el = e.currentTarget;
          setIndex(Math.round(el.scrollLeft / el.clientWidth));
        }}
        className="no-scrollbar flex size-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain"
      >
        {slides.map((s, i) => (
          <figure key={s.src} className="relative size-full shrink-0 snap-center">
            {s.kind === "video" ? (
              <VideoSlide name={name} video={s} active={i === index} />
            ) : (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={s.src}
                  alt={s.alt}
                  loading={i <= 1 ? "eager" : "lazy"}
                  draggable={false}
                  className={cn("size-full select-none", s.fit === "contain" ? "object-contain" : "object-cover")}
                  style={s.position ? { objectPosition: s.position } : undefined}
                />
                {s.caption && (
                  <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-5 pt-10 pb-3.5 text-[13px] text-white/90">
                    {s.alt}
                  </figcaption>
                )}
              </>
            )}
          </figure>
        ))}
      </div>

      {many && (
        <>
          {[
            { dir: -1, Icon: ChevronLeft, side: "left-3", label: "Previous" },
            { dir: 1, Icon: ChevronRight, side: "right-3", label: "Next" },
          ].map(({ dir, Icon, side, label }) => (
            <button
              key={dir}
              type="button"
              aria-label={label}
              onClick={() => go(index + dir)}
              className={cn(
                "absolute top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full bg-black/45 text-white backdrop-blur transition hover:bg-black/65 focus-visible:opacity-100 sm:opacity-0 sm:group-hover/gallery:opacity-100",
                side,
              )}
            >
              <Icon className="size-4" />
            </button>
          ))}
          <div className="absolute right-4 bottom-4 flex gap-1.5" role="tablist" aria-label={`${name}: video and pictures`}>
            {slides.map((s, i) => (
              <button
                key={s.src}
                type="button"
                role="tab"
                aria-selected={i === index}
                aria-label={s.kind === "video" ? "Video" : `Picture ${i + (slides[0].kind === "video" ? 0 : 1)}`}
                onClick={() => go(i)}
                className={cn(
                  "h-1.5 rounded-full transition-[width,background-color] duration-300",
                  i === index ? "w-5 bg-white" : "w-1.5 bg-white/45 hover:bg-white/70",
                )}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/* ---------- Bloom's summary, written out like a reply ---------- */

/** a beat of "thinking" once the popup has opened, before the first word */
const THINK_MS = 900;

/**
 * Plays the saved summary back the way the chat streams a reply: Bloom thinks for a moment, then the
 * words arrive a few at a time and fade in. The full text holds the space from the start, so nothing
 * below it moves, and screen readers get it once, whole.
 */
/** More of what a project makes, under its details: a grid of pictures that each open full size. */
function Made({ name, items }: { name: string; items: MadeImage[] }) {
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const shown = items[index];

  return (
    <section className="border-t border-border px-5 pt-6 pb-7 sm:px-7" aria-labelledby={titleId}>
      <h3 id={titleId} className="text-sm font-medium">
        Gallery
      </h3>
      <p className="mt-1.5 text-[14.5px] leading-7 text-muted-foreground">
        Each one made from a one-line request. Open one to see it full size, with what was asked.
      </p>
      <ul className="mt-4 columns-2 gap-2.5 sm:columns-3">
        {items.map((m, i) => (
          <li key={m.src} className="mb-2.5 break-inside-avoid">
            <button
              type="button"
              onClick={() => {
                setIndex(i);
                setOpen(true);
              }}
              aria-label={`Open the picture of ${m.prompt}`}
              className="group/made relative block w-full overflow-hidden rounded-xl border border-border bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
            >
              <img
                src={m.thumb}
                alt=""
                width={m.width}
                height={m.height}
                loading="lazy"
                decoding="async"
                className="block h-auto w-full transition-transform duration-500 ease-out group-hover/made:scale-[1.02] motion-reduce:transition-none"
              />
              <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t from-black/65 to-transparent px-3 pt-8 pb-2.5 text-left text-xs leading-snug text-white opacity-0 transition-opacity duration-300 group-hover/made:opacity-100 group-focus-visible/made:opacity-100">
                {m.prompt}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <ImageViewer
        open={open}
        onClose={() => setOpen(false)}
        src={shown.src}
        alt={shown.prompt}
        caption={
          <>
            <span className="text-white/90">“{shown.prompt}”</span>
            <br />
            {name}
          </>
        }
      />
    </section>
  );
}

function StreamedSummary({ text, reduce }: { text: string; reduce: boolean }) {
  const words = useMemo(() => text.split(/(?<=\s)/), [text]);
  const [shown, setShown] = useState(reduce ? words.length : 0);
  const [thinking, setThinking] = useState(!reduce);

  useEffect(() => {
    if (reduce) return;
    let i = 0;
    let timer: ReturnType<typeof setTimeout>;
    // uneven gaps, like tokens arriving over the network
    const next = () => {
      i += 1;
      setShown(i);
      if (i < words.length) timer = setTimeout(next, 22 + Math.random() * 38);
    };
    timer = setTimeout(() => {
      setThinking(false);
      next();
    }, THINK_MS);
    return () => clearTimeout(timer);
  }, [words, reduce]);

  const state: MarkState = thinking ? "thinking" : shown < words.length ? "writing" : "idle";

  return (
    <>
      <p className="flex items-center gap-2 text-[12.5px] font-medium text-muted-foreground">
        <Mark state={state} className="size-4 text-foreground" /> {profile.agent}&rsquo;s summary
      </p>
      <div className="mt-2.5 grid text-[15px] leading-7">
        <p className="sr-only">{text}</p>
        <p aria-hidden className="invisible col-start-1 row-start-1">
          {text}
        </p>
        <p aria-hidden className="col-start-1 row-start-1 text-foreground/90">
          {thinking ? (
            <span className="text-shimmer">Thinking…</span>
          ) : (
            words.slice(0, shown).map((w, i) => (
              <span key={i} className={reduce ? undefined : "word-in"}>
                {w}
              </span>
            ))
          )}
        </p>
      </div>
    </>
  );
}

/** Copies the project's own address (/projects/[slug]), which opens straight to this popup. */
function CopyLink({ slug }: { slug: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <button
      type="button"
      onClick={() =>
        navigator.clipboard
          ?.writeText(`${window.location.origin}/projects/${slug}`)
          .then(() => setCopied(true))
          .catch(() => {})
      }
      className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground"
    >
      {copied ? <Check className="size-3.5" /> : <Link2 className="size-3.5" />}
      <span aria-live="polite">{copied ? "Copied" : "Copy link"}</span>
    </button>
  );
}

/* ---------- the popup ---------- */

const noop = () => () => {};

function ProjectModal({
  project,
  onClose,
  onAsk,
}: {
  project?: Project;
  onClose: () => void;
  onAsk?: (prompt: string) => void;
}) {
  const reduce = useReducedMotion();
  const isClient = useSyncExternalStore(noop, () => true, () => false);
  if (!isClient) return null;
  return createPortal(
    <AnimatePresence>
      {project && <Panel key={project.slug} p={project} onClose={onClose} onAsk={onAsk} reduce={!!reduce} />}
    </AnimatePresence>,
    document.body,
  );
}

function Panel({
  p,
  onClose,
  onAsk,
  reduce,
}: {
  p: Project;
  onClose: () => void;
  onAsk?: (prompt: string) => void;
  reduce: boolean;
}) {
  const d = projectDetails[p.slug];
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const slides = useMemo<Slide[]>(
    () => [
      ...(d.video ? [{ kind: "video" as const, ...d.video }] : []),
      { kind: "image", src: p.image, alt: p.name },
      ...d.gallery.map((g) => ({ kind: "image" as const, caption: true, ...g })),
    ],
    [p, d],
  );

  // Escape closes; Tab stays inside; focus goes back to the card afterwards
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (viewingPicture()) return;
      // (Escape in a fullscreen video only leaves fullscreen)
      if (e.key === "Escape" && !document.fullscreenElement) {
        e.stopPropagation();
        onClose();
      }
      // the page's own shortcuts ("/" to type) would reach past the popup
      if (e.key === "/") e.stopPropagation();
      if (e.key === "Tab" && panel.current) {
        const focusable = [
          ...panel.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), video[controls], [tabindex]:not([tabindex='-1'])"),
        ].filter((el) => el.offsetParent !== null);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      before?.focus?.({ preventScroll: true });
    };
  }, [onClose]);

  const lift = reduce ? {} : { y: 18, scale: 0.98 };

  return (
    <div className="fixed inset-0 z-[100] grid place-items-center sm:p-6">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/55 backdrop-blur-[3px]"
      />
      <motion.div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        initial={{ opacity: 0, ...lift }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, ...lift, transition: { duration: 0.16 } }}
        transition={{ duration: 0.32, ease }}
        className="relative flex h-dvh w-full max-w-[980px] flex-col overflow-hidden border-border bg-surface shadow-[0_30px_80px_-20px_rgba(0,0,0,0.5)] outline-none sm:h-auto sm:max-h-[min(900px,92dvh)] sm:rounded-3xl sm:border"
      >
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
          <Gallery name={p.name} slides={slides} />

          <div className="grid gap-8 p-5 sm:p-7 md:grid-cols-[minmax(0,1fr)_250px] md:gap-10">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h2 id={titleId} className="text-2xl font-semibold tracking-tight">
                  {p.name}
                </h2>
                <span className="text-sm text-subtle">{p.period}</span>
              </div>
              <p className="mt-1.5 text-[15px] leading-6 text-muted-foreground">{p.summary}</p>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                {p.links.map((l) => (
                  <a
                    key={l.href}
                    href={l.href}
                    target="_blank"
                    rel="noreferrer"
                    className="group/link inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-[13px] font-medium transition-colors hover:border-border-strong hover:bg-muted"
                  >
                    {l.label}
                    <ArrowUpRight className="size-3.5 text-muted-foreground transition-transform group-hover/link:translate-x-px group-hover/link:-translate-y-px" />
                  </a>
                ))}
                {onAsk && (
                  <button
                    type="button"
                    onClick={() => onAsk(`Tell me about ${p.name}`)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground"
                  >
                    <Mark className="size-3.5" /> Ask {profile.agent}
                  </button>
                )}
                <CopyLink slug={p.slug} />
              </div>

              <section className="mt-7 rounded-2xl border border-border bg-muted/40 p-4 sm:p-5" aria-label={`${profile.agent}'s summary`}>
                <StreamedSummary text={d.bloom} reduce={reduce} />
              </section>

              <section className="mt-7">
                <h3 className="text-sm font-medium">Purpose</h3>
                <p className="mt-1.5 text-[14.5px] leading-7 text-muted-foreground">{d.purpose}</p>
              </section>
              <section className="mt-6">
                <h3 className="text-sm font-medium">What it solves</h3>
                <p className="mt-1.5 text-[14.5px] leading-7 text-muted-foreground">{d.solves}</p>
              </section>
            </div>

            <aside className="md:border-l md:border-border md:pl-8">
              <h3 className="text-sm font-medium">Tech stack</h3>
              <ul className="mt-3 space-y-3">
                {d.stack.map((s) => (
                  <li key={s.name} className="flex items-center gap-3">
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-background text-muted-foreground">
                      <StackLogo item={s} />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{s.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{s.role}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </aside>
          </div>

          {d.made?.length ? <Made name={p.name} items={d.made} /> : null}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-3 right-3 z-10 grid size-9 place-items-center rounded-full bg-black/45 text-white backdrop-blur transition hover:bg-black/65"
        >
          <X className="size-4" />
        </button>
      </motion.div>
    </div>
  );
}
