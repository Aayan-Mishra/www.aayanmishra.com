// /status: whether each project you can try is running. The statuses come from lib/status.ts,
// which is also where to change them.

import type { Metadata } from "next";
import Link from "next/link";
import { BlogLayout } from "@/components/blog/blog-layout";
import { BlurFade } from "@/components/ui/primitives";
import { formatDate } from "@/lib/blog-date";
import { profile } from "@/lib/portfolio";
import { cn } from "@/lib/utils";
import { STATUS_LABEL, services, summary, updated, type Status } from "@/lib/status";

const title = `Status — ${profile.name}`;
const description = "Whether OdysseyXL, Odyssey Pro and Stallion are running, and what's on its way.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/status" },
  openGraph: { type: "website", url: "/status", siteName: profile.name, title, description },
  twitter: { card: "summary_large_image", title, description, creator: `@${profile.handle}` },
};

// the dot beside each status; the word beside it always says the same thing
const DOT: Record<Status, string> = {
  operational: "bg-emerald-500",
  "rolling-out": "bg-sky-500",
  degraded: "bg-amber-500",
  maintenance: "bg-zinc-400",
  outage: "bg-red-500",
};

function StatusLabel({ status, className }: { status: Status; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-2 text-sm text-muted-foreground", className)}>
      <span className={cn("size-2 rounded-full", DOT[status])} aria-hidden="true" />
      {STATUS_LABEL[status]}
    </span>
  );
}

function Name({ name, slug }: { name: string; slug?: string }) {
  if (!slug) return <span className="font-medium tracking-tight">{name}</span>;
  return (
    <Link href={`/projects/${slug}`} className="font-medium tracking-tight transition-colors hover:text-muted-foreground">
      {name}
    </Link>
  );
}

function Note({ children }: { children?: string }) {
  return children ? <p className="mt-0.5 text-sm leading-5 text-subtle">{children}</p> : null;
}

export default function StatusPage() {
  const { overall, headline, rollingOut } = summary();

  return (
    <BlogLayout section={{ href: "/status", label: "Status" }}>
      <BlurFade>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Status</h1>
        <p className="mt-3 text-[15px] leading-6 text-muted-foreground">{description}</p>
      </BlurFade>

      <BlurFade delay={0.05}>
        <div className="mt-10 flex items-start gap-3 rounded-2xl border border-border px-5 py-4">
          <span className={cn("mt-[7px] size-2.5 shrink-0 rounded-full", DOT[overall === "rolling-out" ? "operational" : overall])} aria-hidden="true" />
          <div>
            <p className="font-medium tracking-tight">{headline}</p>
            {rollingOut.length > 0 && (
              <p className="mt-0.5 text-sm text-muted-foreground">Rolling out: {rollingOut.join(", ")}.</p>
            )}
          </div>
        </div>
      </BlurFade>

      <BlurFade delay={0.1}>
        <ul className="mt-6 divide-y divide-border rounded-2xl border border-border">
          {services.map((s) => (
            <li key={s.name} className="px-5 py-4">
              <div className="flex items-baseline justify-between gap-4">
                <div className="min-w-0">
                  <Name name={s.name} slug={s.slug} />
                  <Note>{s.note}</Note>
                </div>
                {!s.parts && <StatusLabel status={s.status} />}
              </div>
              {s.parts && (
                <ul className="mt-2">
                  {s.parts.map((p) => (
                    <li key={p.name} className="flex items-baseline justify-between gap-4 py-1.5 pl-4">
                      <div className="min-w-0">
                        <span className="text-[15px]">{p.name}</span>
                        <Note>{p.note}</Note>
                      </div>
                      <StatusLabel status={p.status} />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      </BlurFade>

      <BlurFade delay={0.15}>
        <p className="mt-6 font-mono text-xs text-subtle">
          Updated <time dateTime={updated}>{formatDate(updated)}</time>
        </p>
      </BlurFade>
    </BlogLayout>
  );
}
