// The Logs page's contents, for admins running the beta, in the Playground's frame
// (app/playground/admin/logs/page.tsx loads it all and checks it's an admin asking): the beta's numbers,
// what was made each day, how people said it came out (./rate.tsx), everyone who has signed in, and the log
// of what people started, made, deleted, and what didn't work or was refused (lib/server/events.ts). Times
// are Sydney time.

import Link from "next/link";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { reasonLabel, type Rating } from "@/lib/playground-ratings";
import type { EventKind, EventWhat, Refusal } from "@/lib/server/events";
import type { LogDay, LogEntry, LogKind, LogPerson } from "@/lib/server/logs";
import type { Viewer } from "@/lib/server/playground-access";
import type { RatingCounts } from "@/lib/server/ratings";
import { cn } from "@/lib/utils";
import { ProfileIcon } from "./profile-icon";
import { Shell, type GpuLeft } from "./shell";
import { Heading } from "./views";

/** how many days of ratings the page adds up */
export const RATED_DAYS = 30;

const TZ = "Australia/Sydney";
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-AU", { timeZone: TZ, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-AU", { timeZone: TZ, day: "numeric", month: "short" }) : "never");
/** a day from the database (already Sydney's), as "16 Dec" */
const dayLabel = (day: string, weekday = false) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-AU", { timeZone: "UTC", day: "numeric", month: "short", ...(weekday && { weekday: "short" }) });
const clock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const gpuTime = (seconds: number) => (seconds < 60 ? `${Math.round(seconds)} s` : `${(seconds / 60).toFixed(1)} min`);
const megabytes = (bytes: number) => (bytes ? `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB` : "empty");

const KIND: Record<EventKind, { label: string; tone: string }> = {
  started: { label: "Started", tone: "bg-muted text-muted-foreground" },
  made: { label: "Made", tone: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" },
  failed: { label: "Didn't work", tone: "bg-red-500/10 text-red-700 dark:text-red-300" },
  refused: { label: "Refused", tone: "bg-amber-500/10 text-amber-800 dark:text-amber-300" },
  deleted: { label: "Deleted", tone: "bg-muted text-muted-foreground" },
};
const WHAT: Record<EventWhat, string> = { image: "Picture", video: "Video", either: "Auto", "2k": "2K video" };
const WHY: Record<Refusal, string> = {
  "library-full": "Their Library was full.",
  "gpu-out": "Today's GPU time had run out.",
  "too-many": "Too many started in a few minutes.",
  "share-used": "They'd used their daily share.",
  "too-big-for-share": "2K needs more than their daily share.",
  "check-failed": "Couldn't check their share or Library (a database hiccup).",
};
const WHEN_FAILED: Record<string, string> = { starting: "while starting", making: "while making it", saving: "while saving it" };
const STATUS: Record<LogPerson["status"], string> = { new: "Signed in only", waiting: "Waiting", approved: "Let in", declined: "Declined" };

const nameOf = (p: LogPerson | undefined) => p?.name || p?.email?.split("@")[0] || "Someone";

/** When someone could start using the Playground: when they were let in (an admin, when they signed up).
 *  Null if they aren't let in. */
function activeSince(p: LogPerson) {
  if (p.isAdmin) return p.signedUpAt;
  return p.status === "approved" ? (p.decidedAt ?? p.joinedAt ?? p.signedUpAt) : null;
}

/** How long ago `iso` was, roughly: "40 min", "5 h", "1 day", "12 days". */
function howLong(iso: string, now: number) {
  const minutes = Math.max(0, (now - Date.parse(iso)) / 60_000);
  if (minutes < 60) return `${Math.max(1, Math.floor(minutes))} min`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h`;
  const days = Math.floor(minutes / (24 * 60));
  return days === 1 ? "1 day" : `${days} days`;
}

export type Filters = { kind?: LogKind; person?: string; before?: string };

/** what the log can be narrowed to, in the order it's offered; the ratings once they're set up */
const SHOW: { kind?: LogKind; label: string; rated?: boolean }[] = [
  { label: "All" },
  { kind: "made", label: "Made" },
  { kind: "liked", label: "Liked", rated: true },
  { kind: "disliked", label: "Not liked", rated: true },
  { kind: "failed", label: "Didn't work" },
  { kind: "refused", label: "Refused" },
  { kind: "started", label: "Started" },
  { kind: "deleted", label: "Deleted" },
];

/** The Logs page's address with these filters. */
function href(f: Filters) {
  const q = new URLSearchParams(Object.entries(f).filter((e): e is [string, string] => !!e[1]));
  const s = q.toString();
  return `/playground/admin/logs${s ? `?${s}` : ""}`;
}

function Tile({ label, value, note }: { label: string; value: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-border p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">{value}</p>
      {note && <p className="mt-1 text-xs text-subtle">{note}</p>}
    </div>
  );
}

/** What was made each day: one bar a day, with each day's numbers on hover or focus, and as a table. */
function MadeChart({ days }: { days: LogDay[] }) {
  const made = days.map((d) => d.images + d.videos + d.upscaled);
  const peak = Math.max(...made, 0);
  // the gridline's value: a round number at or above the busiest day
  const top = peak <= 5 ? 5 : peak <= 10 ? 10 : Math.ceil(peak / 10) * 10;
  return (
    <figure>
      <div className="relative h-44 border-b border-border-strong">
        <div aria-hidden className="absolute inset-x-0 top-0 border-t border-dashed border-border" />
        <span aria-hidden className="absolute top-0 left-0 -translate-y-1/2 bg-background pr-1.5 font-mono text-[10px] text-subtle tabular-nums">
          {top}
        </span>
        <div className="absolute inset-0 flex items-end gap-[2px] pl-6">
          {days.map((d, i) => {
            const n = made[i];
            const edge = i < 3 ? "left-0" : i > days.length - 4 ? "right-0" : "left-1/2 -translate-x-1/2";
            return (
              <div
                key={d.day}
                tabIndex={0}
                aria-label={`${dayLabel(d.day, true)}: ${n} made`}
                className="group relative flex h-full flex-1 items-end justify-center outline-none"
              >
                <div
                  className="w-full max-w-9 rounded-t-[4px] bg-foreground/75 transition-colors group-hover:bg-foreground group-focus-visible:bg-foreground"
                  style={{ height: n ? `max(${(n / top) * 100}%, 3px)` : 0 }}
                />
                <div
                  role="tooltip"
                  className={cn(
                    "pointer-events-none absolute bottom-full z-10 mb-2 hidden rounded-xl border border-border bg-background px-3 py-2 text-xs whitespace-nowrap shadow-lg group-hover:block group-focus-visible:block",
                    edge,
                  )}
                >
                  <p className="font-medium">{dayLabel(d.day, true)}</p>
                  <dl className="mt-1 grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 text-muted-foreground tabular-nums">
                    <dt>Pictures</dt>
                    <dd className="text-right text-foreground">{d.images}</dd>
                    <dt>Videos</dt>
                    <dd className="text-right text-foreground">{d.videos}</dd>
                    {d.upscaled > 0 && (
                      <>
                        <dt>2K videos</dt>
                        <dd className="text-right text-foreground">{d.upscaled}</dd>
                      </>
                    )}
                    <dt>Didn&apos;t work</dt>
                    <dd className="text-right text-foreground">{d.failed}</dd>
                    <dt>Refused</dt>
                    <dd className="text-right text-foreground">{d.refused}</dd>
                    <dt>People</dt>
                    <dd className="text-right text-foreground">{d.people}</dd>
                  </dl>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div aria-hidden className="mt-1.5 flex justify-between pl-6 font-mono text-[10px] text-subtle">
        <span>{dayLabel(days[0].day)}</span>
        <span>{dayLabel(days[Math.floor(days.length / 2)].day)}</span>
        <span>Today</span>
      </div>
      <details className="mt-3 text-xs text-muted-foreground">
        <summary className="cursor-pointer select-none hover:text-foreground">Show as a table</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left tabular-nums">
            <thead className="text-subtle">
              <tr>
                {["Day", "Pictures", "Videos", "2K", "Didn't work", "Refused", "People"].map((h) => (
                  <th key={h} className="py-1 pr-4 font-normal">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...days].reverse().map((d) => (
                <tr key={d.day} className="border-t border-border">
                  <td className="py-1 pr-4">{dayLabel(d.day, true)}</td>
                  <td className="py-1 pr-4">{d.images}</td>
                  <td className="py-1 pr-4">{d.videos}</td>
                  <td className="py-1 pr-4">{d.upscaled}</td>
                  <td className="py-1 pr-4">{d.failed}</td>
                  <td className="py-1 pr-4">{d.refused}</td>
                  <td className="py-1 pr-4">{d.people}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

const liked = ({ up, down }: { up: number; down: number }) => (up + down ? `${up} of ${up + down}` : "none rated");

/** How people said things came out: pictures and videos apart, and what was off, most common first. */
function Opinions({ ratings }: { ratings: RatingCounts }) {
  const { image, video, reasons } = ratings;
  const most = Math.max(...reasons.map((r) => r.n), 1);
  if (!image.up && !image.down && !video.up && !video.down) return <p className="text-sm text-subtle">Nobody has rated anything yet.</p>;
  return (
    <div className="grid gap-8 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <dl className="grid grid-cols-2 content-start gap-4 sm:grid-cols-1">
        {[
          { label: "Pictures liked", n: image },
          { label: "Videos liked", n: video },
        ].map(({ label, n }) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 text-lg font-semibold tracking-tight tabular-nums">{liked(n)}</dd>
          </div>
        ))}
      </dl>
      <div>
        <p className="mb-3 text-xs text-muted-foreground">What was off</p>
        {reasons.length === 0 ? (
          <p className="text-sm text-subtle">No reasons given.</p>
        ) : (
          <ul className="space-y-2.5">
            {reasons.map(({ reason, n }) => (
              <li key={reason} className="grid grid-cols-[9.5rem_minmax(0,1fr)_2rem] items-center gap-3 text-sm">
                <span className="truncate">{reasonLabel(reason)}</span>
                <span aria-hidden className="h-2">
                  <span className="block h-full rounded-r-[4px] bg-foreground/75" style={{ width: `${(n / most) * 100}%` }} />
                </span>
                <span className="text-right text-muted-foreground tabular-nums">{n}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function People({ people, filters }: { people: LogPerson[]; filters: Filters }) {
  const cell = "py-2.5 pr-4 align-top";
  // the page is made on the server for each visit, so this is when it was asked for
  const now = Date.now();
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[860px] text-left text-sm">
        <thead className="text-xs text-subtle">
          <tr>
            {["Person", "Where they stand", "Active for", "Last signed in", "Last active", "Made", "Didn't work", "Library", "GPU today", ""].map((h, i) => (
              <th key={i} className="pb-2 pr-4 font-normal">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {people.map((p) => (
            <tr key={p.id} className={cn("border-t border-border", filters.person === p.id && "bg-muted/60")}>
              <td className={cell}>
                <div className="flex gap-2.5">
                  <ProfileIcon icon={p.icon} className="mt-0.5 size-8" />
                  <div>
                    <p className="font-medium">{nameOf(p)}</p>
                    <p className="text-xs text-subtle">
                      {p.email}
                      {p.provider && ` · ${p.provider === "github" ? "GitHub" : p.provider === "google" ? "Google" : p.provider}`}
                    </p>
                  </div>
                </div>
              </td>
              <td className={cn(cell, "text-muted-foreground")}>{p.isAdmin ? "Admin" : STATUS[p.status]}</td>
              <td className={cell}>
                <ActiveFor since={activeSince(p)} now={now} />
              </td>
              <td className={cn(cell, "text-muted-foreground")}>{date(p.lastSignInAt)}</td>
              <td className={cn(cell, "text-muted-foreground")}>{date(p.lastActiveAt)}</td>
              <td className={cell}>{p.made}</td>
              <td className={cn(cell, p.failed > 0 && "text-red-700 dark:text-red-300")}>{p.failed}</td>
              <td className={cn(cell, "whitespace-nowrap text-muted-foreground")}>
                {p.items} · {megabytes(p.bytes)}
              </td>
              <td className={cn(cell, "text-muted-foreground")}>{gpuTime(p.gpuSeconds)}</td>
              <td className={cn(cell, "text-right")}>
                <Link href={href({ person: p.id })} className="text-xs whitespace-nowrap text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                  Activity
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** How long someone has been let in, and since when; a dash if they aren't. */
function ActiveFor({ since, now }: { since: string | null; now: number }) {
  if (!since) return <span className="text-subtle">—</span>;
  return (
    <>
      <p className="whitespace-nowrap">{howLong(since, now)}</p>
      <p className="text-xs whitespace-nowrap text-subtle">since {date(since)}</p>
    </>
  );
}

/** What one line of the log says under its request. */
function details(e: LogEntry) {
  const d = e.detail;
  const parts: string[] = [];
  switch (e.kind) {
    case "made":
      if (typeof d.width === "number" && typeof d.height === "number" && d.width) parts.push(`${d.width}×${d.height}`);
      if (typeof d.seconds === "number" && d.seconds) parts.push(`${Math.round(d.seconds)} s long`);
      if (e.startedAt) parts.push(`took ${clock(Date.parse(e.at) - Date.parse(e.startedAt))}`);
      if (typeof d.gpu === "number") parts.push(`${gpuTime(d.gpu)} of GPU time`);
      if (!e.item) parts.push("since deleted from their Library");
      break;
    case "failed":
      parts.push(`${typeof d.error === "string" ? d.error : "Something went wrong"}${typeof d.when === "string" && WHEN_FAILED[d.when] ? ` (${WHEN_FAILED[d.when]})` : ""}`);
      if (e.startedAt) parts.push(`after ${clock(Date.parse(e.at) - Date.parse(e.startedAt))}`);
      break;
    case "refused":
      parts.push(WHY[d.why as Refusal] ?? "Refused.");
      break;
    case "started":
      if (typeof d.aspect === "string") parts.push(d.aspect === "auto" ? "Shape: auto" : `Shape: ${d.aspect}`);
      if (typeof d.from === "string") parts.push("Starts from one of their pictures");
      if (typeof d.references === "number" && d.references) parts.push(d.references === 1 ? "1 reference picture" : `${d.references} reference pictures`);
      if (typeof d.project === "string") parts.push(`In their project “${d.project}”`);
      break;
    case "deleted":
      parts.push("Deleted from their Library");
      break;
  }
  return parts.join(" · ");
}

/** What the person who made something said about it. */
function Opinion({ rating }: { rating: Rating }) {
  const Icon = rating.good ? ThumbsUp : ThumbsDown;
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs font-medium", rating.good ? "text-emerald-700 dark:text-emerald-300" : "text-red-700 dark:text-red-300")}>
      <Icon aria-hidden className="size-3.5 shrink-0" />
      {rating.good ? "Liked" : ["Not liked", rating.reasons.map(reasonLabel).join(", ")].filter(Boolean).join(": ")}
    </span>
  );
}

function Entry({ e, person }: { e: LogEntry; person: LogPerson | undefined }) {
  return (
    <li className="flex gap-3 py-3.5">
      <div className="w-14 shrink-0">
        {e.item && (
          <a href={e.item.src} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-lg bg-muted" title="Open it">
            {e.item.kind === "video" ? (
              <video src={e.item.src} preload="metadata" muted playsInline className="aspect-square w-full object-cover" />
            ) : (
              <img src={e.item.src} alt="" loading="lazy" className="aspect-square w-full object-cover" />
            )}
          </a>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
          <Link href={href({ person: e.person })} className="flex items-center gap-1.5 font-medium underline-offset-2 hover:underline">
            {person && <ProfileIcon icon={person.icon} className="size-5" />}
            {nameOf(person)}
          </Link>
          <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", KIND[e.kind].tone)}>{KIND[e.kind].label}</span>
          {e.what && <span className="text-xs text-subtle">{WHAT[e.what]}</span>}
          {e.rating && <Opinion rating={e.rating} />}
        </p>
        {e.prompt && <p className="mt-1 line-clamp-2 text-sm leading-6 text-muted-foreground">“{e.prompt}”</p>}
        <p className="mt-0.5 text-xs text-subtle">{details(e)}</p>
      </div>
      <time dateTime={e.at} className="shrink-0 pt-0.5 font-mono text-[11px] text-subtle">
        {when(e.at)}
      </time>
    </li>
  );
}

type LogData = {
  people: LogPerson[];
  days: LogDay[];
  /** null until ratings are set up */
  ratings: RatingCounts | null;
  entries: LogEntry[];
  /** where the next lot of entries starts, if there are more */
  next: string | null;
};

export function Logs({
  viewer,
  waiting,
  gpu,
  data,
  filters,
}: {
  viewer: Viewer;
  waiting: number;
  gpu: GpuLeft;
  /** "missing" while the log's SQL hasn't been run; "error" if it couldn't be read */
  data: LogData | "missing" | "error";
  filters: Filters;
}) {
  return (
    <Shell viewer={viewer} waiting={waiting} gpu={gpu} here="logs">
      <div className="mx-auto max-w-5xl">
        <Heading title="Logs" note="How the Playground beta is going, and what everyone is making. Only admins see this page." />
        {data === "missing" ? (
          <p className="rounded-2xl bg-muted px-4 py-3 text-sm text-muted-foreground">
            The log isn&apos;t set up yet. Run <code className="font-mono text-xs">supabase/migrations/20261216040000_playground_logs.sql</code> in the Supabase SQL
            editor, then reload.
          </p>
        ) : data === "error" ? (
          <p className="rounded-2xl bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300">The log couldn&apos;t be read just now. Reload to try again.</p>
        ) : (
          <Contents {...data} filters={filters} />
        )}
      </div>
    </Shell>
  );
}

function Contents({ people, days, ratings, entries, next, filters }: LogData & { filters: Filters }) {
  const byId = new Map(people.map((p) => [p.id, p]));
  const week = days.slice(-7);
  const sum = (k: keyof Omit<LogDay, "day">) => week.reduce((n, d) => n + d[k], 0);
  const made7 = sum("images") + sum("videos") + sum("upscaled");
  const failed7 = sum("failed");
  const weekAgo = Date.now() - 7 * 86_400_000;
  const active7 = people.filter((p) => p.lastActiveAt && Date.parse(p.lastActiveAt) >= weekAgo).length;
  const letIn = people.filter((p) => p.status === "approved" && !p.isAdmin).length;
  const waitingNow = people.filter((p) => p.status === "waiting").length;
  const gpuToday = people.reduce((n, p) => n + p.gpuSeconds, 0);
  const gpuAdmins = people.reduce((n, p) => n + (p.isAdmin ? p.gpuSeconds : 0), 0);
  const who = filters.person ? byId.get(filters.person) : undefined;
  const up = ratings ? ratings.image.up + ratings.video.up : 0;
  const rated = ratings ? up + ratings.image.down + ratings.video.down : 0;

  return (
    <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Tile label="Signed in" value={people.length} note={`${letIn} let in · ${waitingNow} waiting`} />
        <Tile label="Active this week" value={active7} note="did anything in 7 days" />
        <Tile label="Made this week" value={made7} note={`${sum("images")} pictures · ${sum("videos") + sum("upscaled")} videos`} />
        <Tile
          label="Didn't work this week"
          value={failed7}
          note={`${made7 + failed7 ? Math.round((failed7 / (made7 + failed7)) * 100) : 0}% of what finished · ${sum("refused")} refused`}
        />
        <Tile
          label={`Liked, last ${RATED_DAYS} days`}
          value={rated ? `${Math.round((up / rated) * 100)}%` : "—"}
          note={!ratings ? "ratings aren't set up yet" : rated ? `${up} thumbs up · ${rated - up} down` : "nothing rated yet"}
        />
        <Tile label="GPU time today" value={gpuTime(gpuToday)} note={`${gpuTime(gpuToday - gpuAdmins)} by people · ${gpuTime(gpuAdmins)} by admins`} />
      </div>

      <section className="mt-8 rounded-3xl border border-border p-5 sm:p-6">
        <h2 className="text-sm font-semibold">Made each day</h2>
        <p className="mt-0.5 mb-6 text-xs text-muted-foreground">Pictures, videos and 2K videos, over the last 14 days. Point at a day for its numbers.</p>
        <MadeChart days={days} />
      </section>

      <section className="mt-8 rounded-3xl border border-border p-5 sm:p-6">
        <h2 className="text-sm font-semibold">How it came out</h2>
        <p className="mt-0.5 mb-5 text-xs text-muted-foreground">
          What people said about the things they made, over the last {RATED_DAYS} days. Choose Not liked below to see each one.
        </p>
        {ratings ? (
          <Opinions ratings={ratings} />
        ) : (
          <p className="text-sm text-muted-foreground">
            Ratings aren&apos;t set up yet. Run <code className="font-mono text-xs">supabase/migrations/20261221020000_playground_ratings.sql</code> in the Supabase SQL
            editor, then reload.
          </p>
        )}
      </section>

      <section className="mt-8">
        <h2 className="text-sm font-semibold">People</h2>
        <p className="mt-0.5 mb-3 text-xs text-muted-foreground">
          Everyone who has signed in, newest first. Active for is how long since they were let in (admins: since they signed up). Made and
          didn&apos;t work count the last 90 days.
        </p>
        {people.length ? <People people={people} filters={filters} /> : <p className="py-8 text-center text-sm text-subtle">Nobody has signed in yet.</p>}
      </section>

      <section className="mt-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Activity</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {who ? (
                <>
                  Just {nameOf(who)}.{" "}
                  <Link href={href({ kind: filters.kind })} className="underline underline-offset-2 hover:text-foreground">
                    Show everyone
                  </Link>
                </>
              ) : (
                "Everything people started, made and deleted, and what didn't work. Kept 90 days."
              )}
            </p>
          </div>
          <nav aria-label="Show" className="flex gap-1.5 overflow-x-auto [scrollbar-width:none]">
            {SHOW.filter((s) => ratings || !s.rated).map(({ kind, label }) => (
              <Link
                key={label}
                href={href({ kind, person: filters.person })}
                aria-current={filters.kind === kind ? "page" : undefined}
                className={cn(
                  "flex h-8 shrink-0 items-center rounded-full px-3.5 text-sm transition-colors",
                  filters.kind === kind ? "bg-foreground text-background" : "bg-muted text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </Link>
            ))}
          </nav>
        </div>
        {entries.length === 0 ? (
          <p className="py-16 text-center text-sm text-subtle">Nothing here yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border border-t border-border">
            {entries.map((e) => (
              <Entry key={e.id} e={e} person={byId.get(e.person)} />
            ))}
          </ul>
        )}
        {(next || filters.before) && (
          <div className="mt-4 flex justify-center gap-2">
            {filters.before && (
              <Link href={href({ kind: filters.kind, person: filters.person })} className="h-9 rounded-full border border-border px-4 text-sm leading-9 text-muted-foreground hover:text-foreground">
                Newest
              </Link>
            )}
            {next && (
              <Link
                href={href({ kind: filters.kind, person: filters.person, before: next })}
                className="h-9 rounded-full border border-border px-4 text-sm leading-9 text-muted-foreground hover:text-foreground"
              >
                Older
              </Link>
            )}
          </div>
        )}
      </section>
    </>
  );
}
