// Cards in the chat come from *tool calls*, never from the model's text.
// The model only decides which tool to call (e.g. get_projects); this map turns
// that call into a card the UI renders from lib/portfolio.ts.
// The browser runs the Groq backend's tool calls through this one function.

import { isTimelineKind, type TimelineKind } from "./milestones";
import { projects } from "./portfolio";

/** 2-3 known, distinct project slugs, or null. */
export function compareSlugs(v: unknown): string[] | null {
  const known = new Set(projects.map((p) => p.slug));
  const slugs = [...new Set(Array.isArray(v) ? v.filter((s): s is string => typeof s === "string" && known.has(s)) : [])].slice(0, 3);
  return slugs.length >= 2 ? slugs : null;
}

export type WidgetSpec =
  | { type: "projects"; slugs?: string[] }
  | { type: "project"; slug: string }
  | { type: "experience" }
  | { type: "skills" }
  | { type: "education" }
  | { type: "publications" }
  | { type: "contact" }
  | { type: "resume" }
  | { type: "profile" }
  | { type: "compare"; slugs: string[] }
  | { type: "timeline"; include?: TimelineKind[] }
  | { type: "blog"; posts: BlogCardPost[] };

export type BlogCardPost = { slug: string; title: string; date: string; summary: string };

/** The posts a blog search found, checked field by field (they arrive over the network). */
function blogPosts(v: unknown): BlogCardPost[] {
  if (!Array.isArray(v)) return [];
  const str = (x: unknown) => (typeof x === "string" ? x : "");
  return v
    .filter((p): p is Record<string, unknown> => !!p && typeof p === "object")
    .map((p) => ({ slug: str(p.slug), title: str(p.title), date: str(p.date), summary: str(p.summary) }))
    .filter((p) => /^[\w.-]+$/.test(p.slug) && p.title && /^\d{4}-\d{2}-\d{2}$/.test(p.date))
    .slice(0, 5);
}

export function widgetForTool(name: string, args: Record<string, unknown> = {}): WidgetSpec | undefined {
  switch (name) {
    case "get_projects":
      return { type: "projects", slugs: Array.isArray(args.slugs) ? (args.slugs as string[]) : undefined };
    case "get_project":
      return typeof args.slug === "string" ? { type: "project", slug: args.slug } : undefined;
    case "get_experience":
      return { type: "experience" };
    case "get_skills":
      return { type: "skills" };
    case "get_education":
      return { type: "education" };
    case "get_publications":
      return { type: "publications" };
    case "get_contact":
      return { type: "contact" };
    case "get_resume":
      return { type: "resume" };
    case "get_profile":
      return { type: "profile" };
    case "compare_projects": {
      const slugs = compareSlugs(args.slugs);
      return slugs ? { type: "compare", slugs } : undefined;
    }
    case "get_timeline":
      return { type: "timeline", include: Array.isArray(args.include) ? args.include.filter(isTimelineKind) : undefined };
    case "search_blog": {
      const posts = blogPosts(args.posts);
      return posts.length ? { type: "blog", posts } : undefined;
    }
    default:
      return undefined; // e.g. end_conversation: no card
  }
}

/** The card for a turn is the one from the last tool that has a card. */
export function widgetForCalls(calls: { name: string; args: Record<string, unknown> }[]) {
  for (let i = calls.length - 1; i >= 0; i--) {
    const w = widgetForTool(calls[i].name, calls[i].args);
    if (w) return w;
  }
  return undefined;
}
