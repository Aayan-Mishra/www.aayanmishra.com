// The waitlist page's contents, in the Playground's frame (app/playground/admin/page.tsx loads the people
// and checks it's an admin asking). The forms run the admin actions in app/playground/actions.ts, which
// check again.

import Link from "next/link";
import { decide, invite, uninvite } from "@/app/playground/actions";
import type { Person, Status, Viewer as Who } from "@/lib/server/playground-access";
import { cn } from "@/lib/utils";
import { Shell, type GpuLeft } from "./shell";
import { Heading } from "./views";

export const TABS: { show: Status; label: string }[] = [
  { show: "waiting", label: "Waiting" },
  { show: "approved", label: "Let in" },
  { show: "declined", label: "Declined" },
];

export const DONE: Record<string, { text: string; good: boolean }> = {
  "let-in": { text: "They were on the list, so they're in now.", good: true },
  invited: { text: "Done: they'll get straight in when they sign in.", good: true },
  "bad-email": { text: "That doesn't look like an email address.", good: false },
  bad: { text: "That didn't work. Reload and try again.", good: false },
  failed: { text: "That didn't go through. Try again.", good: false },
};

const day = (iso: string) => new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });

const small =
  "h-8 rounded-full px-3.5 text-xs font-medium transition-colors";
const primary = `${small} bg-foreground text-background hover:opacity-90`;
const quiet = `${small} border border-border text-muted-foreground hover:bg-muted hover:text-foreground`;

function Row({ p }: { p: Person }) {
  const choices: { decision: Status; label: string; main?: boolean }[] =
    p.status === "waiting"
      ? [
          { decision: "approved", label: "Let in", main: true },
          { decision: "declined", label: "Decline" },
        ]
      : p.status === "approved"
        ? [
            { decision: "waiting", label: "Put back on the list" },
            { decision: "declined", label: "Remove, and delete their Library" },
          ]
        : [
            { decision: "approved", label: "Let in", main: true },
            { decision: "waiting", label: "Put back on the list" },
          ];
  return (
    <li className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start">
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-sm font-medium uppercase">
        {(p.name || p.email || "?").slice(0, 1)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">
          {p.name || "No name"} <span className="font-normal text-subtle">· {p.email}</span>
        </p>
        <p className="mt-0.5 text-xs text-subtle">
          Joined {day(p.joined_at)}
          {p.decided_at && ` · ${p.status === "approved" ? "let in" : "declined"} ${day(p.decided_at)}`}
        </p>
        {p.note && <p className="mt-2 text-sm leading-6 text-muted-foreground">“{p.note}”</p>}
      </div>
      <form action={decide} className="flex shrink-0 gap-2">
        <input type="hidden" name="person" value={p.user_id} />
        {choices.map((c) => (
          <button key={c.decision} type="submit" name="decision" value={c.decision} className={c.main ? primary : quiet}>
            {c.label}
          </button>
        ))}
      </form>
    </li>
  );
}

export function Waitlist({
  viewer,
  waiting,
  gpu,
  people,
  invites,
  show,
  done,
}: {
  viewer: Who;
  waiting: number;
  gpu: GpuLeft;
  people: Person[];
  invites: { email: string }[];
  show: Status;
  done?: string;
}) {
  const shown = people.filter((p) => p.status === show);
  // newest decisions first once decided; the waiting list in the order people joined
  if (show !== "waiting") shown.reverse();
  const message = done ? DONE[done] : undefined;

  return (
    <Shell viewer={viewer} waiting={waiting} gpu={gpu} here="waitlist">
      <div className="mx-auto max-w-3xl">
        <Heading title="Waitlist" note="Who can use Odyssey Playground. Only admins see this page." />

        {message && (
          <p
            role="status"
            className={cn(
              "mb-6 rounded-xl px-3.5 py-2.5 text-sm",
              message.good ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-red-500/10 text-red-700 dark:text-red-300",
            )}
          >
            {message.text}
          </p>
        )}

        <section className="rounded-3xl border border-border p-5 sm:p-6">
          <h2 className="text-sm font-semibold">Let someone in by email</h2>
          <p className="mt-1 text-sm text-muted-foreground">They skip the waitlist: in now if they&apos;ve joined, or as soon as they sign in with that email.</p>
          <form action={invite} className="mt-4 flex gap-2">
            <label htmlFor="invite-email" className="sr-only">
              Email
            </label>
            <input
              id="invite-email"
              name="email"
              type="email"
              required
              maxLength={254}
              placeholder="friend@example.com"
              className="h-10 min-w-0 flex-1 rounded-full border border-border bg-transparent px-4 text-sm outline-none placeholder:text-subtle focus:border-border-strong"
            />
            <button type="submit" className={`${primary} h-10 px-5 text-sm`}>
              Let in
            </button>
          </form>
          {invites.length > 0 && (
            <ul className="mt-4 divide-y divide-border border-t border-border">
              {invites.map((i) => (
                <li key={i.email} className="flex items-center gap-3 py-2.5 text-sm">
                  <span className="min-w-0 flex-1 truncate">{i.email}</span>
                  <span className="text-xs text-subtle">hasn&apos;t signed in yet</span>
                  <form action={uninvite}>
                    <input type="hidden" name="email" value={i.email} />
                    <button type="submit" className={quiet}>
                      Take back
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </section>

        <nav aria-label="Show" className="mt-8 flex gap-1.5">
          {TABS.map((t) => {
            const n = people.filter((p) => p.status === t.show).length;
            return (
              <Link
                key={t.show}
                href={t.show === "waiting" ? "/playground/admin" : `/playground/admin?show=${t.show}`}
                aria-current={show === t.show ? "page" : undefined}
                className={cn(
                  "flex h-8 items-center gap-1.5 rounded-full px-3.5 text-sm transition-colors",
                  show === t.show ? "bg-foreground text-background" : "bg-muted text-muted-foreground hover:text-foreground",
                )}
              >
                {t.label}
                <span className="font-mono text-[11px] opacity-70 tabular-nums">{n}</span>
              </Link>
            );
          })}
        </nav>

        {shown.length === 0 ? (
          <p className="py-16 text-center text-sm text-subtle">
            {show === "waiting" ? "Nobody's waiting." : show === "approved" ? "Nobody's been let in yet." : "Nobody's been declined."}
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-border">
            {shown.map((p) => (
              <Row key={p.user_id} p={p} />
            ))}
          </ul>
        )}
      </div>
    </Shell>
  );
}
