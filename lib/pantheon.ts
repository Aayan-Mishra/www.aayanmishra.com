// What Pantheon Playground's page and its server agree on: the language models people can talk to, what a
// request may contain, and the events a reply streams back as (app/pantheon/chat/route.ts).
//
// The models themselves are listed by the API that runs them (spaces/odysseyxl/llms.json), so a new one shows up
// here without changing the site. MODELS is only what's shown when that list can't be read.

export type PantheonModel = {
  id: string;
  name: string;
  about: string;
  /** thinks out loud before it answers */
  reasoning: boolean;
  /** the most tokens it may write in one reply */
  maxOutput: number;
  temperature: number;
  topP: number;
};

export const MODELS: PantheonModel[] = [
  { id: "athena-3-14b", name: "Athena-3 14B", about: "An all-rounder for writing, code and questions, with a calculator.", reasoning: false, maxOutput: 4096, temperature: 0.7, topP: 0.8 },
  { id: "atlas-flash-7b", name: "Atlas Flash 7B Preview", about: "Thinks before it answers. Quick at maths and code.", reasoning: true, maxOutput: 4096, temperature: 0.6, topP: 0.95 },
  { id: "atlas-pro-7b", name: "Atlas Pro 7B Preview", about: "Thinks for longer, for harder problems.", reasoning: true, maxOutput: 4096, temperature: 0.6, topP: 0.95 },
];

export type Turn = { role: "user" | "assistant"; content: string };

export type Settings = {
  /** what the model is told before the conversation; empty for its own */
  system: string;
  /** null for the model's own */
  temperature: number | null;
  topP: number | null;
  maxTokens: number | null;
};

export const SETTINGS: Settings = { system: "", temperature: null, topP: null, maxTokens: null };

export type ChatBody = { model: string; messages: Turn[]; settings: Settings };

/** Why a reply ended: it was finished, it reached its longest, or time ran out. */
export type Finish = "stop" | "length" | "time";

/** Something a model used while it wrote, and what came of it: "17 * 24" and "408" for a calculator. */
export type ToolUse = { name: string; input: string; output: string; ok: boolean };

/** Why there's no reply. "waking" is worth asking again in a moment; the page does that by itself. */
export type Trouble = "waking" | "limited" | "used-up" | "quota" | "too-long" | "signed-out" | "closed" | "failed";

export type ReplyEvent =
  /** the request is fine, and waiting for a GPU */
  | { type: "start" }
  /** the model is on the GPU */
  | { type: "loaded" }
  | { type: "reasoning" | "text"; text: string }
  /** it used a tool, and carries on with the result */
  | { type: "tool"; tool: ToolUse }
  /** the whole reply: keep this, not what was streamed (a model can end without closing its thinking) */
  | { type: "done"; finish: Finish; text: string; reasoning: string; tools: ToolUse[]; tokens: number }
  | { type: "error"; error: Trouble; message: string };

/** What a request may contain. The page keeps to these, and the server refuses anything past them. */
export const LIMITS = {
  /** characters in one message, with any files added to it */
  message: 24_000,
  /** characters in the whole conversation that's sent; the page leaves out the oldest messages past this */
  conversation: 60_000,
  turns: 60,
  system: 4_000,
  minTokens: 64,
  /** a longer reply wouldn't fit in the time one request has */
  maxTokens: 2048,
};

/** How long a reply may be when nobody's said: longer for a model that thinks first, as its thinking counts too. */
export const usualTokens = (m: { reasoning: boolean; maxOutput: number }) => Math.min(m.maxOutput, m.reasoning ? LIMITS.maxTokens : 1024);

/** Messages each person can send a day. Everyone shares one account's GPU time. */
export const DAILY_MESSAGES = 40;
