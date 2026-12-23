"use client";

// The frame every signed-in Playground page sits in: the sidebar (search, the pages, the waitlist and the
// logs for admins, today's GPU time, your account and its icon), or on a phone a header and a row of pages, around the
// page. In the Studio (./studio.tsx) the pages switch in place; elsewhere, like the waitlist, they're links
// back.

import Link from "next/link";
import { ArrowLeft, ChartColumn, Clock, Compass, Folder, Library as LibraryIcon, LogOut, PenLine, ScrollText, Search, Smile, Users } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { signOut } from "@/app/playground/actions";
import { ThemeToggle } from "@/components/ui/primitives";
import type { Viewer as Person } from "@/lib/server/playground-access";
import type { GpuLeft } from "@/lib/server/playground-gpu";
import { cn } from "@/lib/utils";
import { IconEditor } from "./icon-editor";
import { PantheonLogo } from "@/components/pantheon/logo";
import { PlaygroundLogo } from "./logo";

import type { Page } from "./pages";
import { ProfileIcon } from "./profile-icon";
import { Menu, MenuItem } from "./ui";

export type { Page };

export type { GpuLeft };

const PAGES: { id: Page; label: string; Icon: typeof Compass }[] = [
  { id: "explore", label: "Explore", Icon: Compass },
  { id: "create", label: "Create", Icon: PenLine },
  { id: "projects", label: "Projects", Icon: Folder },
  { id: "library", label: "Library", Icon: LibraryIcon },
  { id: "benchmark", label: "Benchmark", Icon: ChartColumn },
];

const pageHref = (p: Page) => (p === "explore" ? "/playground" : `/playground?page=${p}`);

function Brand() {
  return (
    <Link href="/playground" className="flex items-center gap-2">
      <PlaygroundLogo className="size-6" />
      <span className="text-[15px] tracking-tight whitespace-nowrap">
        <span className="font-semibold">Odyssey</span> <span className="text-muted-foreground">Playground</span>
      </span>
    </Link>
  );
}

/** When the GPU time fills up again, short enough for the panel's header: "in 23 h", "in 40 min". */
function resetsIn(ms: number | null, back: string) {
  if (ms === null) return back;
  const minutes = Math.ceil(ms / 60_000);
  return minutes < 60 ? `in ${minutes} min` : `in ${Math.round(minutes / 60)} h`;
}

/** One kind of GPU time: how much of it is used, of how much, as a bar that turns amber when it's nearly
 *  gone and red when it is, and who used it if that needs saying. Without a total (Hugging Face didn't say),
 *  just what's left. */
function Usage({ label, used, left, of, by }: { label: string; used: number | null; left: number; of: number | null; by?: string }) {
  const pct = used === null || !of ? 0 : Math.min(100, (used / of) * 100);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[13px]">{label}</span>
        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{used === null || of === null ? `${left} min left` : `${used} / ${of} min`}</span>
      </div>
      {used !== null && of !== null && (
        <div
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={of}
          aria-valuenow={used}
          aria-valuetext={`${used} of ${of} minutes used, ${left} left`}
          className="h-1.5 w-full overflow-hidden rounded-full bg-muted"
        >
          <div
            className={cn("h-full rounded-full transition-[width] duration-300", pct >= 100 ? "bg-red-500" : pct >= 90 ? "bg-amber-500" : "bg-foreground")}
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
      {by && <p className="text-[11px] leading-4 text-subtle">{by}</p>}
    </div>
  );
}

/** Who used some of admin time or everyone's time, if it wasn't just the people it's for: "2.4 by people · 1.5 by
 *  admins". Under half a minute outside the Playground is only the two counts rounding differently. */
function usedBy({ people = 0, admins = 0, outside = 0 }: { people?: number; admins?: number; outside?: number }) {
  const extra = [admins > 0 && `${admins} by admins`, outside >= 0.5 && `${outside} outside the Playground`].filter(Boolean);
  return extra.length ? [people > 0 && `${people} by people`, ...extra].filter(Boolean).join(" · ") : undefined;
}

/** Today's GPU time, as a usage panel: your own share, or for admins, admin time (which they use first) and
 *  everyone's time, each used of how much, when it fills up again, and what each thing uses. (Laid out like
 *  Hirael's Usage Dashboard block, MIT, Mohammad Shehadeh.) */
function GpuTime({ gpu }: { gpu: NonNullable<GpuLeft> }) {
  const out = gpu.minutes < gpu.needs.image;
  // on a day the time everyone shares runs low, someone can have less left than their own share
  const busy = !!gpu.share && gpu.minutes < gpu.share.left;
  const left = gpu.admin
    ? `You have ${gpu.minutes} min left: ${gpu.admin.reserve.left > 0 ? "admin time first, then everyone's" : "admin time is used up, so it's everyone's now"}.`
    : busy
      ? `It's busy today, so you have ${gpu.minutes} min left.`
      : `${gpu.minutes} min left for you.`;
  return (
    <section aria-label="GPU time today" className="overflow-hidden rounded-xl border border-border" aria-live="polite">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
        <h3 className="flex items-center gap-1.5 text-[13px] font-medium">
          <Clock className="size-3.5 text-muted-foreground" /> GPU time
        </h3>
        <span className="font-mono text-[10px] tracking-wide text-subtle uppercase">Resets {resetsIn(gpu.resetsIn, gpu.back)}</span>
      </div>
      <div className="flex flex-col gap-3 p-3">
        {gpu.admin ? (
          <>
            <Usage label="Admin time" {...gpu.admin.reserve} by={usedBy({ outside: gpu.admin.reserve.outside })} />
            <Usage label="Everyone's time" {...gpu.admin.everyone} by={usedBy(gpu.admin.everyone)} />
          </>
        ) : (
          <Usage label="Your share" used={gpu.share?.used ?? null} left={gpu.minutes} of={gpu.share?.of ?? null} />
        )}
        <p className={cn("text-[11px] leading-4", out ? "text-red-700 dark:text-red-300" : "text-subtle")}>
          {out ? "Not enough left for a picture today." : `${left} A picture uses up to ${gpu.needs.image} min, a video ${gpu.needs.video}.`}
        </p>
      </div>
    </section>
  );
}

/** The pages only admins have. */
type AdminPage = "waitlist" | "logs";

/** Admins: links to the waitlist, with how many are waiting, and to the logs. */
function AdminLinks({ waiting, here, compact }: { waiting: number; here: Page | AdminPage; compact?: boolean }) {
  return (
    <>
      <AdminLink href="/playground/admin" label="Waitlist" Icon={Users} count={waiting} active={here === "waitlist"} compact={compact} />
      <AdminLink href="/playground/admin/logs" label="Logs" Icon={ScrollText} active={here === "logs"} compact={compact} />
    </>
  );
}

function AdminLink({ href, label, Icon, count = 0, active, compact }: { href: string; label: string; Icon: typeof Users; count?: number; active: boolean; compact?: boolean }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center transition-colors",
        compact ? "h-8 shrink-0 gap-1.5 rounded-full px-3 text-sm" : "w-full gap-2.5 rounded-lg px-2.5 py-2 text-sm",
        active ? "bg-muted text-foreground" : cn("text-muted-foreground hover:text-foreground", !compact && "hover:bg-muted/60"),
      )}
    >
      {!compact && <Icon className="size-4 opacity-80" />}
      {label}
      {count > 0 && (
        <span className={cn("rounded-full bg-foreground px-1.5 font-mono text-[10px] leading-4 text-background tabular-nums", !compact && "ml-auto")}>{count}</span>
      )}
    </Link>
  );
}

function SignOutButton({ className }: { className?: string }) {
  return (
    <form action={signOut}>
      <button
        type="submit"
        aria-label="Sign out"
        title="Sign out"
        className={cn("flex items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground", className)}
      >
        <LogOut className="size-4" />
      </button>
    </form>
  );
}

/** One of the five pages in the nav: a button where pages switch in place, a link elsewhere. */
function PageLink({ id, here, onPage, className, children }: { id: Page; here: Page | AdminPage; onPage?: (p: Page) => void; className: (active: boolean) => string; children: React.ReactNode }) {
  const active = here === id;
  if (onPage)
    return (
      <button type="button" aria-current={active ? "page" : undefined} onClick={() => onPage(id)} className={className(active)}>
        {children}
      </button>
    );
  return (
    <Link href={pageHref(id)} aria-current={active ? "page" : undefined} className={className(active)}>
      {children}
    </Link>
  );
}

export function Shell({
  viewer,
  waiting,
  projects = true,
  gpu,
  here,
  onPage,
  query,
  onQuery,
  searchRef,
  mainRef,
  floating,
  children,
}: {
  viewer: Person;
  waiting: number;
  /** whether projects are set up; if not, there's no page for them */
  projects?: boolean;
  gpu: GpuLeft;
  /** the page you're on */
  here: Page | AdminPage;
  /** switches pages in place; without it, the pages are links to the Studio */
  onPage?: (p: Page) => void;
  /** the search box, when it searches in place; without it, searching opens Explore */
  query?: string;
  onQuery?: (q: string) => void;
  searchRef?: React.Ref<HTMLInputElement>;
  mainRef?: React.Ref<HTMLElement>;
  /** what floats over the bottom of the page, like the prompt bar */
  floating?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [icon, setIcon] = useState(viewer.icon);
  const [changingIcon, setChangingIcon] = useState(false);
  const pages = PAGES.filter((p) => projects || p.id !== "projects");
  const search = (
    <>
      <Search className="size-4 opacity-70" />
      <input
        ref={searchRef}
        name="q"
        {...(onQuery ? { value: query ?? "", onChange: (e: React.ChangeEvent<HTMLInputElement>) => onQuery(e.target.value) } : {})}
        placeholder="Search"
        aria-label="Search what Odyssey Pro has made"
        className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
      />
      <kbd className="font-mono text-[10px] text-subtle">⌘K</kbd>
    </>
  );
  // on a phone the pages are a row that scrolls sideways: keep the one you're on in view
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    row.current?.querySelector<HTMLElement>("[aria-current=page]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [here]);
  const searchBox = "flex h-9 items-center gap-2 rounded-lg border border-border px-2.5 text-sm text-muted-foreground focus-within:border-border-strong";

  return (
    <div className="flex h-dvh overflow-hidden bg-background text-foreground">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-border md:flex">
        <div className="px-4 pt-5 pb-4">
          <Brand />
          <p className="mt-1 pl-8 font-mono text-[10px] text-subtle">Odyssey Pro · alpha</p>
        </div>
        <div className="px-2">
          {onQuery ? (
            <label className={searchBox}>{search}</label>
          ) : (
            // elsewhere, searching opens Explore with what you typed
            <form action="/playground" className={searchBox}>
              {search}
            </form>
          )}
        </div>
        <nav aria-label="Playground" className="mt-3 space-y-0.5 px-2">
          {pages.map(({ id, label, Icon }) => (
            <PageLink
              key={id}
              id={id}
              here={here}
              onPage={onPage}
              className={(active) =>
                cn(
                  "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors",
                  active ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                )
              }
            >
              <Icon className="size-4 opacity-80" />
              {label}
            </PageLink>
          ))}
          {/* not a <Link>: that page may use the microphone and these can't, which only a fresh load changes (next.config.ts) */}
          <a href="/pantheon" className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground">
            <PantheonLogo className="size-4 opacity-80" />
            Pantheon Playground
          </a>
          {viewer.isAdmin && <AdminLinks waiting={waiting} here={here} />}
        </nav>
        <div className="flex-1" />
        <div className="space-y-2 p-2">
          {gpu && <GpuTime gpu={gpu} />}
          <div className="flex items-center gap-2.5 px-2 py-1.5">
            <button
              type="button"
              aria-label="Change your icon"
              title="Change your icon"
              onClick={() => setChangingIcon(true)}
              className="shrink-0 rounded-full ring-border-strong transition-shadow hover:ring-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
            >
              <ProfileIcon icon={icon} className="size-8" />
            </button>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{viewer.name}</span>
              {viewer.email && <span className="block truncate text-[11px] text-subtle">{viewer.email}</span>}
            </span>
            <SignOutButton className="size-8 shrink-0" />
          </div>
          <div className="flex items-center gap-1">
            <Link
              href="/"
              className="group flex flex-1 items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <ArrowLeft className="size-3 transition-transform group-hover:-translate-x-0.5" /> Back to the site
            </Link>
            <ThemeToggle className="size-9 shrink-0" />
          </div>
          <p className="flex gap-1.5 px-2.5 pb-1 text-[11px] text-subtle">
            <Link href="/privacy" className="hover:text-foreground">
              Privacy
            </Link>
            <span aria-hidden="true">·</span>
            <Link href="/terms" className="hover:text-foreground">
              Terms
            </Link>
            <span aria-hidden="true">·</span>
            <Link href="/testing-policy" className="hover:text-foreground">
              Testing Policy
            </Link>
          </p>
        </div>
      </aside>

      <div className="relative flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-border px-4 py-3 md:hidden">
          <Brand />
          {gpu && (
            <span
              className="ml-auto flex shrink-0 items-center gap-1 rounded-full bg-muted px-2 py-1 font-mono text-[11px] whitespace-nowrap text-muted-foreground tabular-nums"
              title={`GPU time left for you today. It fills up again ${gpu.back}.`}
            >
              <Clock className="size-3" /> {gpu.minutes < gpu.needs.image ? "none" : `${gpu.minutes} min`}
            </span>
          )}
          <ThemeToggle className={cn("size-8", !gpu && "ml-auto")} />
          <Menu label="Your account" side="down" align="right" className="flex size-8 justify-center border-0 p-0" button={<ProfileIcon icon={icon} className="size-7" />}>
            {(close) => (
              <>
                <div className="px-3 pt-2 pb-2.5">
                  <p className="truncate text-sm font-medium">{viewer.name}</p>
                  {viewer.email && <p className="max-w-60 truncate text-xs text-subtle">{viewer.email}</p>}
                </div>
                <MenuItem
                  title="Change your icon"
                  icon={<Smile className="size-4" />}
                  onClick={() => {
                    close();
                    setChangingIcon(true);
                  }}
                />
                <form action={signOut}>
                  <MenuItem submit title="Sign out" icon={<LogOut className="size-4" />} />
                </form>
              </>
            )}
          </Menu>
        </header>
        <nav ref={row} aria-label="Playground" className="flex gap-1 overflow-x-auto border-b border-border px-3 py-2 [scrollbar-width:none] md:hidden">
          {pages.map(({ id, label }) => (
            <PageLink
              key={id}
              id={id}
              here={here}
              onPage={onPage}
              className={(active) => cn("flex h-8 shrink-0 items-center rounded-full px-3 text-sm", active ? "bg-muted text-foreground" : "text-muted-foreground")}
            >
              {label}
            </PageLink>
          ))}
          <a href="/pantheon" className="flex h-8 shrink-0 items-center rounded-full px-3 text-sm text-muted-foreground">
            Pantheon
          </a>
          {viewer.isAdmin && <AdminLinks waiting={waiting} here={here} compact />}
        </nav>

        <main ref={mainRef} className="flex-1 overflow-y-auto">
          <div className={cn("mx-auto max-w-6xl px-4 pt-6 sm:px-8 sm:pt-8", floating ? "pb-52" : "pb-16")}>{children}</div>
        </main>

        {floating && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-background via-background/70 to-transparent px-3 pt-10 pb-3 sm:px-6 sm:pb-5">
            {floating}
          </div>
        )}
      </div>

      <IconEditor icon={icon} open={changingIcon} onOpenChange={setChangingIcon} onSaved={setIcon} />
    </div>
  );
}
