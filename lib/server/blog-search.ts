// The AI's blog search: finds the parts of Aayan's posts (content/blog/) that answer a question.
//
// Each post is split into sections at its headings, and sections are ranked by keyword
// relevance (BM25, the classic search-engine formula). Words are compared by their stem, so
// "trained" matches "training", and the post title counts towards every section of that post.
// The posts are read fresh on each search (there are only a handful), so a new post is
// searchable as soon as it's deployed, or saved while running locally.

import { getPostSources, type Post } from "../blog";

export type BlogHit = Pick<Post, "slug" | "title" | "date" | "summary"> & { url: string; excerpts: string[] };

// words that say nothing about what a post covers
const STOP = new Set(
  `a about above after again all also am an and any are as at be been before being between both but by can could
  did do does doing during each few for from further had has have having he her here hers him his how i if in into
  is it its just me more most my no nor not now of off on once only or other our out over own same she should so
  some such than that the their them then there these they this those through to too under until up very was we
  were what when where which while who whom why will with would you your
  aayan aayans mishra blog blogs post posts article articles write writes wrote written writing tell know anything
  something everything please explain detail details info information like likes love loves favourite favorite
  think thinks thought really much many lot lots get got make made use used using`.split(/\s+/),
);

// US spellings → the UK ones the posts use ("license" → "licence", "optimize" → "optimise")
const UK: Record<string, string> = { license: "licence", licensed: "licenced", color: "colour", colors: "colours", favorite: "favourite", center: "centre", behavior: "behaviour", modeling: "modelling" };

/** Crude stemming: enough to make "training", "trained" and "trains" all "train". */
function stem(word: string) {
  const w = (UK[word] ?? word).replace(/iz(e|es|ed|ing|ation)$/, "is$1").replace(/yz(e|es|ed|ing)$/, "ys$1");
  for (const end of ["ing", "ed", "es", "s", "e"]) {
    if (w.endsWith(end) && w.length - end.length >= 3) return w.slice(0, -end.length);
  }
  return w;
}

function terms(text: string) {
  return text
    .toLowerCase()
    .replace(/(\d)\.(?=\d)/g, "$1_") // keep version numbers whole: "3.0" stays one word, not "3" and "0"
    .replace(/[^a-z0-9_]+/g, " ")
    .split(" ")
    .filter((w) => w && !STOP.has(w))
    .map(stem);
}

/** Markdown → plain text: drops images, keeps link text, keeps code but squashes its spacing. */
function plain(md: string) {
  return md
    .replace(/```([^\n]*)\n([\s\S]*?)```/g, (_, lang: string, code: string) =>
      `Code${lang.trim() ? ` (${lang.trim().toLowerCase()})` : ""}: ${code.replace(/\s+/g, " ").trim()}\n\n`,
    )
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^\s*[-*+]\s+/gm, "• ")
    .replace(/\*\*|__|`/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

type Section = { post: Post; heading: string; text: string; words: string[] };

const CHUNK = 650; // characters: about one or two paragraphs

/** Each post cut into small passages: split at its headings, then into a paragraph or two, so
 *  an excerpt starts where the match is rather than at the top of a long section. */
function sections(): Section[] {
  const out: Section[] = [];
  for (const { post, body } of getPostSources()) {
    const titleWords = terms(`${post.title} ${post.title} ${post.summary}`);
    for (const part of body.split(/\n(?=#{1,6}\s)/)) {
      const heading = part.match(/^#{1,6}\s+(.+)/)?.[1]?.replace(/\*\*/g, "").trim() ?? "";
      const paras = plain(part).split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
      let buf = "";
      const flush = () => {
        if (!buf) return;
        // a passage from further down a section still says which section it's from
        const text = heading && !buf.startsWith(heading) ? `${heading}: ${buf}` : buf;
        out.push({ post, heading, text, words: [...titleWords, ...terms(text)] });
        buf = "";
      };
      for (const para of paras) {
        if (buf && buf.length + para.length > CHUNK) flush();
        buf = buf ? `${buf}\n\n${para}` : para;
      }
      flush();
    }
  }
  return out;
}

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max).replace(/\s+\S*$/, "")}…` : s);
const toHit = (post: Post, excerpts: string[]): BlogHit => ({
  slug: post.slug,
  title: post.title,
  date: post.date,
  summary: post.summary,
  url: `/blog/${post.slug}`,
  excerpts,
});

/** The posts that best answer `query`, each with its most relevant passages. An empty or
 *  generic query ("what has he written?") lists the newest posts instead. */
export function searchBlog(query: string, { maxPosts = 3, maxExcerpts = 2, excerptChars = 700 } = {}) {
  const q = [...new Set(terms(query))];
  if (q.length === 0) {
    return { query, mode: "latest" as const, posts: getPostSources().slice(0, 5).map(({ post }) => toHit(post, [])) };
  }

  const docs = sections();
  const N = docs.length;
  const avgLen = docs.reduce((n, d) => n + d.words.length, 0) / Math.max(N, 1);
  const df = new Map(q.map((t) => [t, docs.filter((d) => d.words.includes(t)).length]));
  const k1 = 1.2;
  const b = 0.75;

  const scored = docs
    .map((d) => {
      let score = 0;
      let matched = 0;
      for (const t of q) {
        const tf = d.words.filter((w) => w === t).length;
        if (!tf) continue;
        matched++;
        const n = df.get(t) ?? 0;
        const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
        score += (idf * tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * d.words.length) / avgLen));
      }
      // sections that cover more of the question's words rank higher
      return { d, score: score * (0.5 + (0.5 * matched) / q.length) };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);

  // group by post, best post first, keeping each post's best sections
  const byPost = new Map<string, { post: Post; best: number; parts: Section[] }>();
  for (const { d, score } of scored) {
    const entry = byPost.get(d.post.slug) ?? { post: d.post, best: score, parts: [] };
    if (entry.parts.length < maxExcerpts) entry.parts.push(d);
    byPost.set(d.post.slug, entry);
  }
  const top = [...byPost.values()].sort((a, b) => b.best - a.best);
  // drop posts that only matched weakly compared with the best one
  const cutoff = (top[0]?.best ?? 0) * 0.5;
  const posts = top
    .filter((p) => p.best >= cutoff)
    .slice(0, maxPosts)
    .map((p) => toHit(p.post, p.parts.map((s) => clip(s.text, excerptChars))));

  return { query, mode: "search" as const, posts };
}
