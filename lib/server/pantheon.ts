// Pantheon Playground's side of the language-model API (spaces/odysseyxl, `chat` and `chat_models`).
//
// Its GPU time comes from an account of its own, LLM_HF_TOKEN, never from HF_TOKEN's, which is for Odyssey's
// pictures and videos. So without LLM_HF_TOKEN it's closed, rather than quietly using the other one.

import "server-only";
import { DAILY_MESSAGES, LIMITS, MODELS, usualTokens, type ChatBody, type Finish, type PantheonModel, type ReplyEvent, type ToolUse, type Turn } from "../pantheon";
import { readQuota } from "./gpu-budget";
import { callSpace, streamSpace } from "./gradio";
import { DAY } from "./guard";
import { hitsSoFar } from "./rate-limit";
import { spaceState } from "./space-state";

const spaceUrl = () => process.env.LLM_SPACE_URL || process.env.ODYSSEY_SPACE_URL;
const token = () => process.env.LLM_HF_TOKEN?.trim() ?? "";

/** Whether the language models are connected here. */
export const pantheonReady = () => !!spaceUrl() && !!token();

export type Stage = "ready" | "starting" | "off";
export type Listed = PantheonModel & { stage: Stage };

const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const num = (v: unknown, or: number) => (typeof v === "number" && Number.isFinite(v) ? v : or);

/** One model as the API lists it; null if it isn't one. */
function listed(v: unknown): Listed | null {
  if (!v || typeof v !== "object") return null;
  const m = v as Record<string, unknown>;
  const id = text(m.id, 64);
  if (!/^[a-z0-9][a-z0-9._-]*$/.test(id)) return null;
  const defaults = (m.defaults ?? {}) as Record<string, unknown>;
  const stage = (m.status as { stage?: unknown } | undefined)?.stage;
  return {
    id,
    name: text(m.name, 60) || id,
    // the site's own line about it, if it has one
    about: MODELS.find((k) => k.id === id)?.about ?? text(m.about, 160),
    reasoning: m.reasoning === true,
    maxOutput: num(m.max_output, LIMITS.maxTokens),
    temperature: num(defaults.temperature, 0.7),
    topP: num(defaults.top_p, 1),
    stage: stage === "ready" ? "ready" : stage === "failed" || stage === "off" ? "off" : "starting",
  };
}

const asleep = (stage: Stage): Listed[] => MODELS.map((m) => ({ ...m, stage }));

let last: { at: number; list: Promise<Listed[]> } | null = null;
let keptMs = 0;

async function ask(): Promise<Listed[]> {
  // a sleeping Space answers nothing until it's up, so ask Hugging Face first (which also wakes it)
  const state = await spaceState(spaceUrl());
  if (state === "waking") return asleep("starting");
  if (state === "down") return asleep("off");
  const res = await callSpace(spaceUrl(), "chat_models", [], { signal: new AbortController().signal, timeoutMs: 6000, tag: "pantheon", token: token() });
  const list = "output" in res && Array.isArray(res.output) ? res.output.map(listed).filter((m) => m !== null) : [];
  return list.length ? list : asleep("starting");
}

/** The models people can talk to and whether each is ready, asked at most every minute, or every few seconds
 *  while any is still starting. With `patience`, it waits that many milliseconds at most, then says they're
 *  starting. */
export async function pantheonModels(patience?: number): Promise<Listed[]> {
  if (!pantheonReady()) return asleep("off");
  if (patience) return Promise.race([pantheonModels(), new Promise<Listed[]>((r) => setTimeout(() => r(asleep("starting")), patience))]);
  if (!last || Date.now() - last.at > keptMs) {
    keptMs = 60_000;
    const list = ask();
    last = { at: Date.now(), list };
    if ((await list).some((m) => m.stage === "starting")) keptMs = 4_000;
  }
  return last.list;
}

/** What the page shows of the day so far: this person's messages, and for admins, who have no daily limit, the
 *  GPU minutes everyone shares. */
export type Today = { messages: { used: number; of: number } | null; gpu: { left: number; of: number | null } | null };

export async function today(person: { id: string; isAdmin: boolean }): Promise<Today> {
  if (!pantheonReady()) return { messages: null, gpu: null };
  if (!person.isAdmin) return { messages: { used: Math.min(DAILY_MESSAGES, await hitsSoFar("pantheon-day", person.id, DAY)), of: DAILY_MESSAGES }, gpu: null };
  const said = await readQuota(token());
  return { messages: null, gpu: said && { left: Math.floor(said.left / 60), of: said.total && Math.round(said.total / 60) } };
}

const inWords = (ms: number) => {
  const hours = Math.ceil(ms / 3_600_000);
  return hours <= 1 ? "within the hour" : `in about ${hours} hours`;
};
/** When someone's own messages start again: the count is by UTC day. */
export const messagesBack = () => inWords(DAY - (Date.now() % DAY));

/** A request as the page sends it, checked; null if it isn't one. */
export function readChat(raw: unknown): ChatBody | null {
  if (!raw || typeof raw !== "object") return null;
  const { model, messages, settings } = raw as Record<string, unknown>;
  if (typeof model !== "string" || model.length > 64 || !Array.isArray(messages) || !messages.length || messages.length > LIMITS.turns) return null;
  const turns: Turn[] = [];
  let total = 0;
  for (const m of messages) {
    const { role, content } = (m ?? {}) as Record<string, unknown>;
    // never a system message: that's a setting, and only one
    if ((role !== "user" && role !== "assistant") || typeof content !== "string" || !content.trim() || content.length > LIMITS.message) return null;
    total += content.length;
    turns.push({ role, content });
  }
  if (total > LIMITS.conversation || turns.at(-1)?.role !== "user") return null;
  const s = (settings ?? {}) as Record<string, unknown>;
  const within = (v: unknown, low: number, high: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : null);
  const maxTokens = within(s.maxTokens, LIMITS.minTokens, LIMITS.maxTokens);
  return {
    model,
    messages: turns,
    settings: {
      system: text(s.system, LIMITS.system).trim(),
      temperature: within(s.temperature, 0, 2),
      topP: within(s.topP, 0.05, 1),
      maxTokens: maxTokens && Math.round(maxTokens),
    },
  };
}

const FINISHES: Finish[] = ["stop", "length", "time"];

/** A tool the model used, as the API reports it. A calculator's input is its one sum. */
function toolUse(e: Record<string, unknown>): ToolUse {
  const input = (e.input ?? {}) as Record<string, unknown>;
  const shown = typeof input.expression === "string" ? input.expression : JSON.stringify(input);
  return { name: text(e.name, 64), input: shown.slice(0, 500), output: text(e.output, 500), ok: e.ok === true };
}

/** Asks the model, and yields its reply as it's written. Always ends with "done" or "error". */
export async function* reply(chat: ChatBody, model: PantheonModel, signal: AbortSignal, timeoutMs: number): AsyncGenerator<ReplyEvent> {
  const { system, temperature, topP, maxTokens } = chat.settings;
  const request = {
    model: chat.model,
    messages: [...(system ? [{ role: "system", content: system }] : []), ...chat.messages],
    max_tokens: Math.min(model.maxOutput, maxTokens ?? usualTokens(model)),
    ...(temperature !== null && { temperature }),
    ...(topP !== null && { top_p: topP }),
  };
  const said = { reasoning: "", text: "" };
  const tools: ToolUse[] = [];
  for await (const got of streamSpace(spaceUrl(), "chat", [request], { signal, timeoutMs, tag: "pantheon", token: token() })) {
    if ("error" in got) {
      // out of time with something written: keep it
      if (got.error === "timeout" && (said.text || said.reasoning))
        return yield { type: "done", finish: "time", ...said, tools, tokens: 0 };
      return yield trouble(got.error === "quota" ? "quota" : got.error === "not_connected" ? "closed" : got.error === "timeout" ? "slow" : got.error);
    }
    const e = (got.value ?? {}) as Record<string, unknown>;
    if (e.type === "start") yield { type: "start" };
    else if (e.type === "loaded") yield { type: "loaded" };
    else if ((e.type === "reasoning" || e.type === "text") && typeof e.text === "string") {
      said[e.type] += e.text;
      yield { type: e.type, text: e.text };
    } else if (e.type === "tool") {
      const tool = toolUse(e);
      tools.push(tool);
      yield { type: "tool", tool };
    } else if (e.type === "done") {
      const message = (e.message ?? {}) as Record<string, unknown>;
      return yield {
        type: "done",
        finish: FINISHES.find((f) => f === e.finish) ?? "stop",
        text: typeof message.content === "string" ? message.content : said.text,
        reasoning: typeof message.reasoning === "string" ? message.reasoning : said.reasoning,
        tools,
        tokens: num((e.usage as Record<string, unknown> | undefined)?.completion_tokens, 0),
      };
    } else if (e.type === "error") return yield trouble(String(e.error));
  }
  yield trouble("failed");
}

/** An error the page can show. What the API itself said stays in the server's log. */
function trouble(why: string): ReplyEvent {
  switch (why) {
    case "not_ready":
      return { type: "error", error: "waking", message: "It's still starting up." };
    case "quota":
      return { type: "error", error: "quota", message: "Today's GPU time for the language models is used up. It fills up again within a day." };
    case "bad_request":
      return { type: "error", error: "too-long", message: "That conversation is too long for this model. Start a new chat, or take out a file." };
    case "closed":
      return { type: "error", error: "closed", message: "The language models aren't connected right now." };
    case "busy":
      return { type: "error", error: "failed", message: "Lots of people are asking at once. Try again in a moment." };
    case "slow":
      return { type: "error", error: "failed", message: "It took too long to get a GPU. Try again in a moment." };
    default:
      return { type: "error", error: "failed", message: "It couldn't answer just now. Try again." };
  }
}
