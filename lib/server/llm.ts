// Streaming chat-completions client with provider fallback.
//
// Both providers speak the OpenAI-compatible API (models are set in lib/ai-config.ts).
// Groq is tried first. If it refuses a request before anything streams (rate limit, outage,
// bad key), the same request goes to Cloudflare Workers AI instead. A provider that hit a
// limit is skipped until the time it gave, so later requests don't wait on it.

import "server-only";
import { MODELS } from "../ai-config";

export type ToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

export type ChatMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export class LlmError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** e.g. "tool_use_failed": the model wrote a tool call the provider couldn't parse */
    readonly code?: string,
  ) {
    super(message);
  }
}

type ProviderId = keyof typeof MODELS;

type Provider = {
  id: ProviderId;
  url: string;
  key: string;
  model: string;
  /** provider-specific request fields */
  extra: Record<string, unknown>;
  headers?: (sessionId?: string) => Record<string, string>;
};

/** The providers that have keys set, in the order they're tried. */
export function providers(): Provider[] {
  const env = process.env;
  const list: Provider[] = [];
  if (env.GROQ_API_KEY) {
    list.push({
      id: "groq",
      url: `${env.GROQ_BASE_URL ?? "https://api.groq.com/openai/v1"}/chat/completions`,
      key: env.GROQ_API_KEY,
      model: MODELS.groq,
      // instruct mode: fast answers, no thinking (Groq's recommended settings for it)
      extra: { reasoning_effort: "none" },
    });
  }
  if (env.CLOUDFLARE_API_TOKEN && (env.CLOUDFLARE_ACCOUNT_ID || env.CLOUDFLARE_BASE_URL)) {
    list.push({
      id: "cloudflare",
      url: `${env.CLOUDFLARE_BASE_URL ?? `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/v1`}/chat/completions`,
      key: env.CLOUDFLARE_API_TOKEN,
      model: MODELS.cloudflare,
      extra: {
        // Thinking off, through the model's chat template (GLM and Qwen both read enable_thinking).
        // Thinking would be billed as output and slows the first word.
        chat_template_kwargs: { enable_thinking: false },
        // Headroom in case thinking can't be switched off: it would eat into this budget first.
        // GLM's output is cheap, and Cloudflare has no per-minute output cap like Groq's.
        max_completion_tokens: 1024,
        stream_options: { include_usage: true },
      },
      // keeps a conversation on one model instance, so its repeated prefix is billed at the cached rate
      headers: (sessionId): Record<string, string> => (sessionId ? { "x-session-affinity": sessionId.slice(0, 64) } : {}),
    });
  }
  return list;
}

export const hasProvider = () => providers().length > 0;

/** provider -> time (ms) before which it's skipped */
const skipUntil = new Map<ProviderId, number>();

type StreamOptions = {
  messages: ChatMessage[];
  tools?: unknown[];
  /** the model must call one of the tools this time, rather than answer in text */
  requireTool?: boolean;
  signal?: AbortSignal;
  /** the conversation id; Cloudflare uses it to keep prompt caching warm */
  sessionId?: string;
  onText: (delta: string) => void;
  /** text passed to onText so far was thinking after all: drop it (the real answer follows) */
  onReset?: () => void;
};

/**
 * One streamed completion. Text is passed to onText as it arrives;
 * tool calls (which stream in fragments) are stitched together and returned at the end.
 */
export async function streamCompletion(opts: StreamOptions) {
  const all = providers();
  if (all.length === 0) throw new LlmError("No AI provider key is set", 500);

  const now = Date.now();
  const ready = all.filter((p) => (skipUntil.get(p.id) ?? 0) <= now);
  const order = ready.length ? ready : all; // all skipped: try anyway, the estimate may be off

  let lastError: unknown;
  for (const [i, p] of order.entries()) {
    const hasFallback = i < order.length - 1;
    let res: Response;
    try {
      res = await open(p, opts, hasFallback);
    } catch (err) {
      if (opts.signal?.aborted || !hasFallback) throw err;
      console.warn(`[llm] ${p.id} unavailable, trying ${order[i + 1].id}: ${String((err as Error).message).slice(0, 160)}`);
      lastError = err;
      continue;
    }
    // Once a response is streaming, errors aren't retried elsewhere: text may already be on screen.
    return { ...(await read(res, opts.onText, opts.onReset)), provider: p.id };
  }
  throw lastError;
}

/** Sends the request; resolves with a streaming response or throws LlmError. */
async function open(p: Provider, { messages, tools, requireTool, signal, sessionId }: StreamOptions, hasFallback: boolean) {
  const body = JSON.stringify({
    model: p.model,
    messages,
    ...(tools?.length ? { tools, tool_choice: requireTool ? "required" : "auto", parallel_tool_calls: true } : {}),
    stream: true,
    temperature: 0.7,
    top_p: 0.8,
    // answers are a sentence or two next to a card; also keeps each request under
    // Groq's free 1,000-output-tokens-a-minute cap
    max_completion_tokens: 400,
    ...p.extra,
  });

  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(p.url, {
        method: "POST",
        signal,
        headers: { Authorization: `Bearer ${p.key}`, "Content-Type": "application/json", ...p.headers?.(sessionId) },
        body,
      });
    } catch (err) {
      if (signal?.aborted) throw err;
      skipUntil.set(p.id, Date.now() + 30_000);
      throw new LlmError(`${p.id}: network error: ${(err as Error).message}`, 503);
    }
    if (res.ok && res.body) return res;

    let detail = res.statusText;
    try {
      const j = await res.json();
      detail = j?.error?.message ?? j?.errors?.[0]?.message ?? detail;
    } catch {}

    const wait = res.status === 429 ? retryAfterMs(res, detail) : null;
    // A short wait is worth it on the only provider; with a fallback, switch instead.
    if (wait !== null && wait <= (hasFallback ? 2_000 : 20_000) && attempt < 2) {
      await sleep(wait + 250, signal);
      continue;
    }

    if (res.status === 429) {
      // daily allowance used up (e.g. Cloudflare's 10,000 Neurons): skip until it resets
      const daily = /daily|per day|neurons|TPD|RPD/i.test(detail);
      skipUntil.set(p.id, Date.now() + (daily ? untilUtcMidnight() : (wait ?? 60_000)));
    } else if (res.status >= 500 || res.status === 401 || res.status === 403) {
      skipUntil.set(p.id, Date.now() + (res.status >= 500 ? 30_000 : 5 * 60_000));
    }
    if (res.status === 401 || res.status === 403) console.error(`[llm] ${p.id} rejected the API key (${res.status})`);
    throw new LlmError(`${p.id}: ${detail}`, res.status);
  }
}

async function read(res: Response, onText: (delta: string) => void, onReset?: () => void) {
  const calls: ToolCall[] = [];
  let promptTokens = 0;
  let cachedTokens = 0;
  let outputTokens = 0;
  let thinkingChars = 0; // reasoning sent separately from the answer (should stay 0: thinking is off)
  const think = thinkFilter(onText, onReset);
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += value;
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      const data = line.startsWith("data:") ? line.slice(5).trim() : "";
      if (!data || data === "[DONE]") continue;
      const chunk = JSON.parse(data);
      if (chunk.error) {
        if (chunk.error.failed_generation && process.env.NODE_ENV !== "production") {
          console.warn("[llm] failed generation:", String(chunk.error.failed_generation).slice(0, 600));
        }
        throw new LlmError(chunk.error.message ?? "stream error", 500, chunk.error.code);
      }
      const usage = chunk.x_groq?.usage ?? chunk.usage;
      if (usage?.prompt_tokens) promptTokens = usage.prompt_tokens;
      if (usage?.prompt_tokens_details?.cached_tokens) cachedTokens = usage.prompt_tokens_details.cached_tokens;
      if (usage?.completion_tokens) outputTokens = usage.completion_tokens;
      const delta = chunk.choices?.[0]?.delta;
      if (!delta) continue;
      if (typeof delta.content === "string" && delta.content) think.push(delta.content);
      for (const r of [delta.reasoning_content, delta.reasoning]) if (typeof r === "string") thinkingChars += r.length;
      for (const tc of delta.tool_calls ?? []) {
        const c = (calls[tc.index ?? 0] ??= { id: "", type: "function", function: { name: "", arguments: "" } });
        if (tc.id) c.id = tc.id;
        if (tc.function?.name) c.function.name += tc.function.name;
        if (tc.function?.arguments) c.function.arguments += tc.function.arguments;
      }
    }
  }

  const toolCalls = calls.filter((c) => c.function.name).map((c, i) => ({ ...c, id: c.id || `call_${i}` }));
  return { text: think.visible(), toolCalls, promptTokens, cachedTokens, outputTokens, thinkingChars };
}

/** The answer without the model's thinking. */
function withoutThinking(raw: string, final: boolean) {
  let v = raw.replace(/<think>[\s\S]*?(<\/think>\s*|$)/g, "");
  // Thinking can also start without an opening tag (the chat template opens it), so the model
  // writes a draft, then "</think>", then the answer. Everything before a stray </think> is thinking.
  const close = v.lastIndexOf("</think>");
  if (close !== -1) v = v.slice(close + "</think>".length);
  if (final) return v.trim();
  // hold back a partial "<think>" or "</think>" at the very end until we know what it is
  const tail = v.match(/<\/?t?h?i?n?k?$/);
  if (tail && ("<think>".startsWith(tail[0]) || "</think>".startsWith(tail[0]))) v = v.slice(0, v.length - tail[0].length);
  return v.trimStart();
}

/**
 * Keeps the model's thinking out of streamed text. Thinking is switched off, but some replies
 * include it anyway. If text already passed on turns out to have been thinking, onReset is
 * called and the real answer is passed on from the start.
 */
function thinkFilter(emit: (s: string) => void, onReset?: () => void) {
  let raw = "";
  let sent = "";
  return {
    push(s: string) {
      raw += s;
      const v = withoutThinking(raw, false);
      if (!v.startsWith(sent)) {
        onReset?.();
        sent = "";
      }
      if (v.length > sent.length) {
        emit(v.slice(sent.length));
        sent = v;
      }
    },
    visible: () => withoutThinking(raw, true),
  };
}

/** How long the provider asks us to wait: retry-after header, or "try again in 1m4.5s" in the message. */
function retryAfterMs(res: Response, message: string): number | null {
  const header = Number(res.headers.get("retry-after"));
  if (Number.isFinite(header) && header > 0) return header * 1000;
  const m = message.match(/try again in ((?:[\d.]+(?:ms|h|m|s))+)/i);
  if (!m) return null;
  let ms = 0;
  for (const [, n, unit] of m[1].matchAll(/([\d.]+)(ms|h|m|s)/gi)) {
    ms += Number(n) * { ms: 1, s: 1000, m: 60_000, h: 3_600_000 }[unit.toLowerCase() as "ms" | "s" | "m" | "h"];
  }
  return ms;
}

function untilUtcMidnight() {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now.getTime();
}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}
