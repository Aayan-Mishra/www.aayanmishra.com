// His resume as text, for the agent's read_resume tool. content/resume.md is the same file the
// PDF is built from (scripts/build-resume.py), so the two never disagree.

import fs from "node:fs";
import path from "node:path";

const FILE = path.join(process.cwd(), "content", "resume.md");
let cached: string | undefined;

/** The resume's Markdown, without the phone number (visitors get his email instead). */
export function resumeText() {
  cached ??= fs
    .readFileSync(FILE, "utf8")
    .replace(/\s*·\s*\+?\d[\d ]{7,}\d/g, "")
    .trim();
  return cached;
}
