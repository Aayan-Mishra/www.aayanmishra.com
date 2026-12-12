// Cards in the chat come from *tool calls*, never from the model's text.
// The model only decides which tool to call (e.g. get_projects); this map turns
// that call into a card the UI renders from lib/portfolio.ts.
// The browser runs the Groq backend's tool calls through this one function.

import type { Detection } from "./chat-protocol";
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
  | { type: "blog"; posts: BlogCardPost[] }
  /** Stallion's boxes over the photo the visitor sent (the photo is added by lib/use-chat.ts) */
  | { type: "detection"; model: string; detections: Detection[]; inferenceMs: number | null; image?: string };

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

/** Stallion's result, checked field by field (it arrives over the network). */
function detectionSpec(v: unknown): WidgetSpec | undefined {
  if (!v || typeof v !== "object" || "error" in v) return undefined;
  const r = v as Record<string, unknown>;
  const n = (x: unknown) => typeof x === "number" && Number.isFinite(x);
  const detections = (Array.isArray(r.detections) ? r.detections : [])
    .filter((d): d is Detection => !!d && typeof d === "object" && typeof d.label === "string" && n(d.confidence) && Array.isArray(d.box) && d.box.length === 4 && d.box.every(n))
    .slice(0, 20);
  return { type: "detection", model: typeof r.model === "string" ? r.model : "Stallion", detections, inferenceMs: n(r.inferenceMs) ? (r.inferenceMs as number) : null };
}

export function widgetForTool(name: string, args: Record<string, unknown> = {}, result?: unknown): WidgetSpec | undefined {
  switch (name) {
    case "run_stallion":
      return detectionSpec(result);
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

/** The card for a turn is the one from the last tool that has a card, except that Stallion's
 *  boxes always win: the visitor sent a photo to see them. */
export function widgetForCalls(calls: { name: string; args: Record<string, unknown>; result?: unknown }[]) {
  const stallion = calls.find((c) => c.name === "run_stallion");
  const boxes = stallion && widgetForTool(stallion.name, stallion.args, stallion.result);
  if (boxes) return boxes;
  for (let i = calls.length - 1; i >= 0; i--) {
    const w = widgetForTool(calls[i].name, calls[i].args, calls[i].result);
    if (w) return w;
  }
  return undefined;
}
