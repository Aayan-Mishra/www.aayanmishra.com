// Each post's link preview: its title and summary in the site's dark theme.

import { formatDate, getPost, getPosts } from "@/lib/blog";
import { HOST, blogImage } from "@/lib/og";
import { profile } from "@/lib/portfolio";

export const alt = `A post on ${profile.name}'s blog`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export function generateStaticParams() {
  return getPosts().map((p) => ({ slug: p.slug }));
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = getPost(slug)?.post;
  return blogImage({
    title: post?.title ?? "Blog",
    summary: post && post.summary !== post.title ? post.summary : "",
    footer: post ? `${formatDate(post.date)}  ·  ${HOST}/blog` : `${HOST}/blog`,
  });
}
