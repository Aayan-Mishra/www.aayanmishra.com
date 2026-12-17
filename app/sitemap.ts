// /sitemap.xml: tells search engines which pages exist: the main page (chat and Regular mode
// share it), each project's own page, the blog, each post, the status page, and the privacy, terms and
// testing policy pages.
import type { MetadataRoute } from "next";
import { getPosts } from "@/lib/blog";
import { getLegal } from "@/lib/legal";
import { projects } from "@/lib/portfolio";
import { projectDetails } from "@/lib/project-details";
import { SITE_URL } from "@/lib/site";
import { updated } from "@/lib/status";

export default function sitemap(): MetadataRoute.Sitemap {
  const posts = getPosts().filter((p) => !p.draft);
  return [
    { url: SITE_URL, lastModified: new Date(), changeFrequency: "monthly", priority: 1 },
    ...projects
      .filter((p) => projectDetails[p.slug])
      .map((p) => ({ url: `${SITE_URL}/projects/${p.slug}`, changeFrequency: "monthly" as const, priority: 0.7 })),
    { url: `${SITE_URL}/blog`, lastModified: posts[0] ? new Date(posts[0].date) : new Date(), changeFrequency: "weekly", priority: 0.8 },
    ...posts.map((p) => ({
      url: `${SITE_URL}/blog/${p.slug}`,
      lastModified: new Date(p.date),
      changeFrequency: "yearly" as const,
      priority: 0.6,
    })),
    { url: `${SITE_URL}/status`, lastModified: new Date(updated), changeFrequency: "daily", priority: 0.4 },
    ...(["privacy", "terms", "testing-policy"] as const).map((name) => ({
      url: `${SITE_URL}/${name}`,
      lastModified: new Date(getLegal(name).updated),
      changeFrequency: "yearly" as const,
      priority: 0.2,
    })),
  ];
}
