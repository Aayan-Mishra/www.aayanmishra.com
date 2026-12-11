import type { Metadata } from "next";
import Link from "next/link";
import { BlogLayout } from "@/components/blog/blog-layout";
import { BlurFade } from "@/components/ui/primitives";
import { formatDate, getPosts } from "@/lib/blog";
import { profile } from "@/lib/portfolio";

const title = `Blog — ${profile.name}`;
const description = "Write-ups on the models I build and train, from Athena to OdysseyXL.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/blog" },
  // the preview image comes from app/blog/opengraph-image.tsx
  openGraph: { type: "website", url: "/blog", siteName: profile.name, title, description },
  twitter: { card: "summary_large_image", title, description, creator: `@${profile.handle}` },
};

export default function BlogIndex() {
  const posts = getPosts();
  const years = [...new Set(posts.map((p) => p.date.slice(0, 4)))];

  return (
    <BlogLayout>
      <BlurFade>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Blog</h1>
        <p className="mt-3 text-[15px] leading-6 text-muted-foreground">{description}</p>
      </BlurFade>

      {posts.length === 0 ? (
        <p className="mt-12 text-sm text-subtle">No posts yet.</p>
      ) : (
        <div className="mt-12 space-y-10">
          {years.map((year, yi) => (
            <section key={year} aria-labelledby={`y-${year}`}>
              <BlurFade delay={0.05 + yi * 0.05}>
                <h2 id={`y-${year}`} className="mb-2 font-mono text-xs text-subtle">
                  {year}
                </h2>
              </BlurFade>
              <ul>
                {posts
                  .filter((p) => p.date.startsWith(year))
                  .map((p, i) => (
                    <li key={p.slug}>
                      <BlurFade delay={0.08 + yi * 0.05 + i * 0.04}>
                        <Link
                          href={`/blog/${p.slug}`}
                          className="group -mx-3 flex items-baseline gap-4 rounded-xl px-3 py-3 transition-colors hover:bg-muted/60"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="flex items-center gap-2 font-medium tracking-tight">
                              <span className="truncate">{p.title}</span>
                              {p.draft && (
                                <span className="shrink-0 rounded-full border border-border px-1.5 py-px text-[10px] font-normal text-subtle">
                                  Draft
                                </span>
                              )}
                            </p>
                            {p.summary && p.summary !== p.title && (
                              <p className="mt-0.5 line-clamp-2 text-sm leading-5 text-muted-foreground">{p.summary}</p>
                            )}
                          </div>
                          <time dateTime={p.date} className="shrink-0 font-mono text-xs text-subtle tabular-nums">
                            {formatDate(p.date).replace(/ \d{4}$/, "")}
                          </time>
                        </Link>
                      </BlurFade>
                    </li>
                  ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </BlogLayout>
  );
}
