// The blog page's link preview.

import { getPosts } from "@/lib/blog";
import { HOST, blogImage } from "@/lib/og";
import { profile } from "@/lib/portfolio";

export const alt = `${profile.name}'s blog`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  const n = getPosts().filter((p) => !p.draft).length;
  return blogImage({
    title: "Write-ups on the models I build",
    summary: "How my language and image models were made, and what they can do.",
    footer: `${n} post${n === 1 ? "" : "s"}  ·  ${HOST}/blog`,
  });
}
