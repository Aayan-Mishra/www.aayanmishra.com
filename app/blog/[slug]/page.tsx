import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { BlogLayout } from "@/components/blog/blog-layout";
import { BlurFade } from "@/components/ui/primitives";
import { formatDate, getPost, getPosts, type Post } from "@/lib/blog";
import { profile } from "@/lib/portfolio";

type Props = { params: Promise<{ slug: string }> };

// Every post is built ahead of time. Any other /blog/... address reaches getPost(), finds no
// file and gets a 404 (it isn't locked to this list, so a post added while `npm run dev` is
// running opens straight away).
export function generateStaticParams() {
  return getPosts().map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const found = getPost(slug);
  if (!found) return {};
  const { post } = found;
  const title = `${post.title} — ${profile.name}`;
  const description = post.summary || post.title;
  return {
    title,
    description,
    alternates: { canonical: `/blog/${post.slug}` },
    // the preview image comes from ./opengraph-image.tsx
    openGraph: {
      type: "article",
      url: `/blog/${post.slug}`,
      siteName: profile.name,
      title,
      description,
      publishedTime: post.date,
      authors: [profile.name],
    },
    twitter: { card: "summary_large_image", title, description, creator: `@${profile.handle}` },
    ...(post.draft && { robots: { index: false } }),
  };
}

export default async function PostPage({ params }: Props) {
  const { slug } = await params;
  const found = getPost(slug);
  if (!found) notFound();
  const { post, html } = found;

  const posts = getPosts();
  const i = posts.findIndex((p) => p.slug === post.slug);
  const newer = i > 0 ? posts[i - 1] : undefined;
  const older = i >= 0 ? posts[i + 1] : undefined;

  return (
    <BlogLayout>
      <article>
        <BlurFade>
          <Link
            href="/blog"
            className="group mb-8 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-3.5 transition-transform group-hover:-translate-x-0.5" /> All posts
          </Link>
          <h1 className="text-3xl leading-tight font-semibold tracking-tight text-balance sm:text-4xl">{post.title}</h1>
          <p className="mt-3 flex flex-wrap items-center gap-x-2 text-sm text-subtle">
            <time dateTime={post.date}>{formatDate(post.date)}</time>
            <span aria-hidden="true">·</span>
            <span>{post.minutes} min read</span>
            {post.draft && (
              <span className="rounded-full border border-border px-1.5 py-px text-[10px] text-subtle">Draft: only visible locally</span>
            )}
          </p>
        </BlurFade>

        <BlurFade delay={0.08}>
          {/* the post's own Markdown, turned into HTML while building (lib/blog.ts) */}
          <div className="blog-prose mt-10" dangerouslySetInnerHTML={{ __html: html }} />
        </BlurFade>
      </article>

      {(newer || older) && (
        <nav aria-label="More posts" className="mt-16 grid gap-3 border-t border-border pt-8 sm:grid-cols-2">
          {older ? <PostLink post={older} label="Older" /> : <span className="hidden sm:block" />}
          {newer && <PostLink post={newer} label="Newer" alignEnd />}
        </nav>
      )}
    </BlogLayout>
  );
}

function PostLink({ post, label, alignEnd }: { post: Post; label: string; alignEnd?: boolean }) {
  return (
    <Link
      href={`/blog/${post.slug}`}
      className={
        "group rounded-2xl border border-border p-4 transition-colors hover:border-border-strong hover:bg-muted/40" +
        (alignEnd ? " sm:text-right" : "")
      }
    >
      <span className={"flex items-center gap-1 text-xs text-subtle" + (alignEnd ? " sm:justify-end" : "")}>
        {!alignEnd && <ArrowLeft className="size-3 transition-transform group-hover:-translate-x-0.5" />}
        {label}
        {alignEnd && <ArrowRight className="size-3 transition-transform group-hover:translate-x-0.5" />}
      </span>
      <span className="mt-1 block truncate text-sm font-medium">{post.title}</span>
    </Link>
  );
}
