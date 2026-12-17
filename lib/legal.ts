// The Privacy Policy, the Terms of Service and Odyssey Playground's Testing Policy: Markdown files in
// content/legal/, shown at /privacy, /terms and /testing-policy. To change one, edit its file and set
// `updated` in its header to the day you changed it. If people should accept it again before using the
// Playground, change AGREEMENT in lib/playground-policies.ts too.

import fs from "node:fs";
import path from "node:path";
import { renderMarkdown } from "./blog";

export type LegalName = "privacy" | "terms" | "testing-policy";
export type LegalDoc = { title: string; updated: string; summary: string; html: string };

export function getLegal(name: LegalName): LegalDoc {
  const file = path.join(process.cwd(), "content", "legal", `${name}.md`);
  const raw = fs.readFileSync(file, "utf8");
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) throw new Error(`content/legal/${name}.md: it needs a header between --- lines`);
  const meta: Record<string, string> = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^(\w+):\s*(.*?)\s*$/);
    if (kv) meta[kv[1]] = kv[2].replace(/^(["'])([\s\S]*)\1$/, "$2");
  }
  if (!meta.title || !/^\d{4}-\d{2}-\d{2}$/.test(meta.updated ?? "")) {
    throw new Error(`content/legal/${name}.md: the header needs a title and an updated date (YYYY-MM-DD)`);
  }
  return { title: meta.title, updated: meta.updated, summary: meta.summary ?? "", html: renderMarkdown(m[2]) };
}
