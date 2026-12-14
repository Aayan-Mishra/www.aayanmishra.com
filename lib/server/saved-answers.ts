// Saved answers for the suggested questions on the empty chat screen (lib/starters.ts).
// Most visitors start with one of those, so answering them from here is instant and uses none
// of the AI's daily allowance. The cards come from the same tools the AI would call, so they
// always match lib/portfolio.ts.
//
// The wording is written by hand, so each answer guards itself: it's skipped (and the AI
// answers instead) when its `valid` check fails or a **bold** name in it no longer appears in
// its tools' results. If you change the parts of lib/portfolio.ts an answer talks about,
// update the answer here too.

import { parsePeriod } from "../milestones";
import { events, experience, projects } from "../portfolio";
import { starterPrompts } from "../starters";
import { followUpsFor, runTool } from "./tools";

type Starter = (typeof starterPrompts)[number]["label"];
type SavedAnswer = {
  tools: string[];
  /** the facts the wording relies on */
  valid: () => boolean;
  text: () => string;
};

const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const count = (n: number) => NUMBERS[n] ?? String(n);
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

const startOf = (period: string) => {
  const { y, m } = parsePeriod(period).start;
  return y * 12 + (m ?? 0);
};
const byStart = () => [...projects].sort((a, b) => startOf(a.period) - startOf(b.period));
const oldest = () => byStart()[0];
const newest = () => byStart().at(-1);

const SAVED: Record<Starter, SavedAnswer> = {
  "What is he building right now?": {
    tools: ["get_projects"],
    valid: () =>
      projects[0]?.slug === "athena" &&
      newest()?.slug === "odyssey-pro" &&
      projects.every((p) => parsePeriod(p.period).ongoing),
    text: () =>
      `All ${count(projects.length)} of his projects are still active, with **Athena**, an LLM for STEM and general ` +
      `language tasks, as the flagship. The newest is **Odyssey Pro**, an agentic multimodal generation system, now in alpha.`,
  },
  "Show me his projects": {
    tools: ["get_projects"],
    valid: () => projects[0]?.slug === "athena" && oldest()?.slug === "odysseyxl",
    text: () =>
      `${capital(count(projects.length))} projects, from language models and image and video generation to search, education, ` +
      `computer vision and protein folding. **Athena** is the flagship, and **OdysseyXL** has been going the longest, since ` +
      `${parsePeriod(oldest().period).start.y}.`,
  },
  "Where has he worked?": {
    tools: ["get_experience"],
    valid: () => experience.length === 3 && events.length === 1,
    text: () =>
      `He volunteers with **Cohere Labs** as an Open Science Research Engineer, contributing to Global MMLU Lite, ` +
      `a multilingual benchmark, with a focus on English to Odia translation. He also worked as a software ` +
      `developer at **Steam Explorers**, a paid role from January 2025 to September 2026, helping build and maintain ` +
      `their website and platform and looking after the computers used in their programs. In December 2025 he did ` +
      `work experience at **Hometown Pharmacy**, building their intranet: a stock management and inventory tracking ` +
      `system, plus their website and admin portal. Separately, he was ` +
      `invited to attend the ` +
      `**AI Engineer Code Summit** in New York in November 2025.`,
  },
  "What's his tech stack?": {
    tools: ["get_skills"],
    valid: () => true,
    text: () =>
      `Mostly Python and machine learning: **PyTorch**, with Hugging Face's **Transformers** and **Diffusers** for ` +
      `training and fine-tuning models, and **Unsloth** to make fine-tuning faster. On the infrastructure side he ` +
      `works with Docker and all three major clouds, and he builds on AI models from **OpenAI**, **Anthropic** and ` +
      `Google's **Vertex AI**.`,
  },
};

const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[?.!\s]+$/, "");

const BY_QUESTION = new Map(Object.entries(SAVED).map(([q, a]) => [normalize(q), a]));

export type SavedReply = {
  calls: { id: string; name: string; out: ReturnType<typeof runTool> }[];
  text: string;
  followUps: string[];
};

/** The saved answer for this question, or null if there isn't one (or it no longer holds). */
export function savedAnswer(question: string): SavedReply | null {
  const saved = BY_QUESTION.get(normalize(question));
  if (!saved || !saved.valid()) return null;
  const calls = saved.tools.map((name, i) => ({ id: `saved_${i}`, name, out: runTool(name, {}) }));
  const text = saved.text();
  // links left out: a project's name in its GitHub URL doesn't mean the project is still called that
  const facts = JSON.stringify(calls.map((c) => c.out.result)).replace(/https?:\/\/[^"]*/g, "");
  const stale = [...text.matchAll(/\*\*(.+?)\*\*/g)].find(([, name]) => !facts.includes(name));
  if (stale) {
    console.warn(`[chat] saved answer skipped: "${stale[1]}" isn't in the portfolio data any more`);
    return null;
  }
  return { calls, text, followUps: followUpsFor(saved.tools) };
}
