// The blog: one Markdown file per post in content/blog/. The file name is the post's address
// (content/blog/athena3.md → /blog/athena3), so renaming a file changes its link.
//
// Each file starts with a short header:
//   ---
//   title: "Post title"
//   date: "2026-12-11"
//   summary: "One or two sentences for the blog page and link previews."
//   draft: true        (optional: shown only in `npm run dev` until you remove it)
//   ---
// Files starting with "_" (like _template.md) are ignored. Everything is read while the site
// builds, so a new post goes live with the next deploy.

import fs from "node:fs";
import path from "node:path";
import { Marked, type Tokens } from "marked";

export type Post = {
  slug: string;
  title: string;
  date: string; // YYYY-MM-DD
  summary: string;
  draft: boolean;
  minutes: number; // reading time
};

const DIR = path.join(process.cwd(), "content", "blog");
const SHOW_DRAFTS = process.env.NODE_ENV !== "production";

/** Splits the header from the body. Values may be quoted or bare; true/false become booleans. */
function parseFile(file: string, raw: string) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) throw new Error(`content/blog/${file}: it needs a header between --- lines (see _template.md)`);
  const meta: Record<string, string | boolean> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^(\w+):\s*(.*?)\s*$/);
    if (!kv) continue;
    let value: string | boolean = kv[2].replace(/^(["'])([\s\S]*)\1$/, "$2");
    if (value === "true" || value === "false") value = value === "true";
    meta[kv[1]] = value;
  }
  return { meta, body: m[2] };
}

function readPost(file: string) {
  const slug = file.replace(/\.md$/, "");
  const { meta, body } = parseFile(file, fs.readFileSync(path.join(DIR, file), "utf8"));
  const title = typeof meta.title === "string" ? meta.title : "";
  const date = typeof meta.date === "string" ? meta.date : "";
  // a clear message at build time beats a broken page
  if (!title) throw new Error(`content/blog/${file}: the header is missing a title`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`content/blog/${file}: date should look like "2026-12-11"`);
  const words = body.replace(/```[\s\S]*?```|!\[[^\]]*\]\([^)]*\)|<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;
  const post: Post = {
    slug,
    title,
    date,
    summary: typeof meta.summary === "string" ? meta.summary : "",
    draft: meta.draft === true,
    minutes: Math.max(1, Math.round(words / 220)),
  };
  return { post, body };
}

function files() {
  if (!fs.existsSync(DIR)) return [];
  return fs.readdirSync(DIR).filter((f) => f.endsWith(".md") && !f.startsWith("_"));
}

/** Every published post, newest first (drafts too while running locally). */
export function getPosts(): Post[] {
  return files()
    .map((f) => readPost(f).post)
    .filter((p) => SHOW_DRAFTS || !p.draft)
    .sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
}

/** Every published post with its raw Markdown, newest first (used by the AI's blog search). */
export function getPostSources(): { post: Post; body: string }[] {
  return files()
    .map(readPost)
    .filter(({ post }) => SHOW_DRAFTS || !post.draft)
    .sort((a, b) => b.post.date.localeCompare(a.post.date));
}

export function getPost(slug: string) {
  const file = `${slug}.md`;
  if (!files().includes(file)) return null;
  const { post, body } = readPost(file);
  if (post.draft && !SHOW_DRAFTS) return null;
  return { post, html: renderMarkdown(body) };
}

export { formatDate } from "./blog-date";

// ---------------------------------------------------------------------------------------------
// Markdown → HTML. The posts are your own files, so HTML written inside them is kept as is.

const escapeAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

export function renderMarkdown(md: string) {
  const ids = new Map<string, number>();
  const marked = new Marked({
    gfm: true,
    renderer: {
      // The page already shows the title as the only <h1>, so every heading in a post moves down
      // one level (# → h2). Each gets an id, so a section can be linked to.
      heading({ tokens, depth }: Tokens.Heading) {
        const inner = this.parser.parseInline(tokens);
        const level = Math.min(depth + 1, 6);
        const base =
          inner
            .replace(/<[^>]+>/g, "")
            .replace(/&[a-z0-9#]+;/gi, "")
            .toLowerCase()
            .replace(/[^\p{L}\p{N}]+/gu, "-")
            .replace(/^-+|-+$/g, "") || "section";
        const n = ids.get(base) ?? 0;
        ids.set(base, n + 1);
        const id = n ? `${base}-${n}` : base;
        return `<h${level} id="${id}"><a href="#${id}" class="anchor" aria-hidden="true" tabindex="-1">#</a>${inner}</h${level}>\n`;
      },
      // links to other sites open in a new tab
      link({ href, title, tokens }: Tokens.Link) {
        const inner = this.parser.parseInline(tokens);
        const external = /^https?:\/\//.test(href);
        return `<a href="${escapeAttr(href)}"${title ? ` title="${escapeAttr(title)}"` : ""}${
          external ? ' target="_blank" rel="noreferrer"' : ""
        }>${inner}</a>`;
      },
      image({ href, title, text }: Tokens.Image) {
        return `<img src="${escapeAttr(href)}" alt="${escapeAttr(text)}"${
          title ? ` title="${escapeAttr(title)}"` : ""
        } loading="lazy" decoding="async">`;
      },
    },
  });
  // a table can be wider than the page; wrap it so it scrolls sideways instead
  return (marked.parse(md) as string).replace(/<table>/g, '<div class="table-wrap"><table>').replace(/<\/table>/g, "</table></div>");
}
