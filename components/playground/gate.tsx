// What people see at /playground before they're let in: sign in, join the waitlist, "you're on the
// list", or "not this time". Server-rendered; the forms call app/playground/actions.ts.

import Link from "next/link";
import { ArrowLeft, Check } from "lucide-react";
import { siGoogle } from "simple-icons";
import { joinWaitlist, signOut } from "@/app/playground/actions";
import { GithubIcon } from "@/components/ui/primitives";
import type { Access, Provider } from "@/lib/server/playground-access";
import { ITEMS } from "./data";
import { PlaygroundLogo } from "./logo";

const ERRORS: Record<string, string> = {
  "sign-in": "Signing in didn't finish. Try again.",
  join: "That didn't go through. Try again.",
};

const PROVIDER: Record<Provider, { label: string; icon: React.ReactNode }> = {
  google: {
    label: "Continue with Google",
    icon: (
      <svg viewBox="0 0 24 24" className="size-4" aria-hidden fill="currentColor">
        <path d={siGoogle.path} />
      </svg>
    ),
  },
  github: { label: "Continue with GitHub", icon: <GithubIcon className="size-4" /> },
};

// Odyssey Pro's own pictures behind the card (only ones that are part of the site already)
const WALL = ITEMS.slice(0, 12);

const button =
  "flex h-11 w-full items-center justify-center gap-2.5 rounded-full text-sm font-medium transition-opacity hover:opacity-90";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });

function SignedInAs({ email }: { email: string | null }) {
  return (
    <form action={signOut} className="mt-6 flex items-center justify-center gap-1.5 text-xs text-subtle">
      {email && <span className="truncate">Signed in as {email}</span>}
      {email && <span aria-hidden>·</span>}
      <button type="submit" className="underline-offset-2 hover:text-foreground hover:underline">
        Sign out
      </button>
    </form>
  );
}

function Body({ access, methods }: { access: Exclude<Access, { state: "in" }>; methods: Provider[] }) {
  switch (access.state) {
    case "signed-out":
      return (
        <>
          <p className="text-[15px] leading-6 text-muted-foreground">
            Make pictures and short videos with sound with Odyssey Pro. It&apos;s invite-only while it&apos;s in alpha: sign in to join the waitlist.
          </p>
          <div className="mt-6 space-y-2.5">
            {methods.length === 0 && <p className="rounded-2xl bg-muted px-4 py-3 text-sm text-muted-foreground">Signing in isn&apos;t open yet. Check back soon.</p>}
            {methods.map((p, i) => (
              // a plain link, not <Link>: it leaves for Google or GitHub, and mustn't be prefetched
              <a key={p} href={`/auth/sign-in?provider=${p}`} className={`${button} ${i === 0 ? "bg-foreground text-background" : "border border-border hover:bg-muted"}`}>
                {PROVIDER[p].icon}
                {PROVIDER[p].label}
              </a>
            ))}
          </div>
          <p className="mt-5 text-xs leading-5 text-subtle">
            Your name and email are kept to run the waitlist, and once you're in, what you make is kept in your own Library, and in a log I can see while it's being tested. No passwords. By continuing you agree to the{" "}
            <Link href="/terms" className="underline underline-offset-2 hover:text-foreground">
              Terms
            </Link>{" "}
            and the{" "}
            <Link href="/privacy" className="underline underline-offset-2 hover:text-foreground">
              Privacy Policy
            </Link>
            .
          </p>
        </>
      );
    case "new":
      return (
        <>
          <p className="text-[15px] leading-6 text-muted-foreground">
            Hi {access.viewer.name}. Places open a few at a time while it&apos;s in alpha.
          </p>
          <form action={joinWaitlist} className="mt-6 text-left">
            <label htmlFor="note" className="text-sm font-medium">
              What would you like to make? <span className="font-normal text-subtle">(optional)</span>
            </label>
            <textarea
              id="note"
              name="note"
              rows={3}
              maxLength={280}
              placeholder="Posters for my band, a short film's opening shot…"
              className="mt-2 w-full resize-none rounded-2xl border border-border bg-transparent px-3.5 py-3 text-sm outline-none placeholder:text-subtle focus:border-border-strong"
            />
            <button type="submit" className={`${button} mt-3 bg-foreground text-background`}>
              Join the waitlist
            </button>
          </form>
          <SignedInAs email={access.viewer.email} />
        </>
      );
    case "waiting":
      return (
        <>
          <p className="mx-auto flex w-fit items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1 text-sm font-medium text-emerald-700 dark:text-emerald-300">
            <Check className="size-3.5" /> You&apos;re on the list
          </p>
          <p className="mt-4 text-[15px] leading-6 text-muted-foreground">
            You joined on {day(access.joinedAt)}. Once you&apos;re let in, this page opens the Playground, so come back any time.
          </p>
          {access.note && <p className="mt-4 rounded-2xl bg-muted px-4 py-3 text-left text-sm leading-6 text-muted-foreground">“{access.note}”</p>}
          <Link href="/" className={`${button} mt-6 border border-border hover:bg-muted`}>
            Try Odyssey Pro in Bloom meanwhile
          </Link>
          <SignedInAs email={access.viewer.email} />
        </>
      );
    case "declined":
      return (
        <>
          <p className="text-[15px] leading-6 text-muted-foreground">
            The Playground can&apos;t take everyone while it&apos;s in alpha, sorry. You can still make pictures and videos with Odyssey Pro in Bloom.
          </p>
          <Link href="/" className={`${button} mt-6 bg-foreground text-background`}>
            Ask Bloom
          </Link>
          <SignedInAs email={access.viewer.email} />
        </>
      );
    case "closed":
      return (
        <>
          <p className="text-[15px] leading-6 text-muted-foreground">
            {access.why === "error" ? "The Playground can't open right now. Try again in a minute." : "The Playground is closed for now."} You can still make pictures and videos with Odyssey Pro in Bloom.
          </p>
          {access.why === "not-set-up" && process.env.NODE_ENV === "development" && (
            <p className="mt-4 rounded-2xl bg-muted px-4 py-3 text-left font-mono text-xs leading-5 text-muted-foreground">
              Supabase isn&apos;t set up: add SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY to .env.local, then run supabase/migrations.
            </p>
          )}
          <Link href="/" className={`${button} mt-6 bg-foreground text-background`}>
            Ask Bloom
          </Link>
        </>
      );
  }
}

const TITLE: Record<Exclude<Access, { state: "in" }>["state"], string> = {
  "signed-out": "Odyssey Playground",
  new: "Join the waitlist",
  waiting: "Odyssey Playground",
  declined: "Not this time",
  closed: "Odyssey Playground",
};

export function Gate({ access, methods, error }: { access: Exclude<Access, { state: "in" }>; methods: Provider[]; error?: string }) {
  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-background text-foreground">
      <div aria-hidden className="absolute inset-0 grid grid-cols-3 gap-2 p-2 opacity-35 sm:grid-cols-4 lg:grid-cols-6">
        {WALL.map((i) => (
          <img key={i.id} src={i.src} alt="" className="aspect-[3/4] w-full rounded-2xl object-cover" />
        ))}
      </div>
      <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-background/70 via-background/85 to-background" />

      <header className="relative flex items-center px-5 py-4">
        <Link href="/" className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground">
          <ArrowLeft className="size-3.5" /> Back to the site
        </Link>
      </header>

      <main className="relative flex flex-1 items-center justify-center px-4 pb-16">
        <section className="w-full max-w-md rounded-3xl border border-border bg-background/90 p-8 text-center shadow-2xl backdrop-blur-xl sm:p-10">
          <PlaygroundLogo className="mx-auto size-14" />
          <p className="mt-5 font-mono text-[11px] tracking-[0.25em] text-subtle">INVITE-ONLY · ALPHA</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">{TITLE[access.state]}</h1>
          {error && ERRORS[error] && (
            <p role="alert" className="mt-4 rounded-xl bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
              {ERRORS[error]}
            </p>
          )}
          <div className="mt-3">
            <Body access={access} methods={methods} />
          </div>
        </section>
      </main>
    </div>
  );
}
