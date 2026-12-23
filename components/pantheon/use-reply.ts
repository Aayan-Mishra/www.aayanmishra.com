"use client";

// Asks a model for a reply and follows it as it's written (app/pantheon/chat/route.ts). While the model is
// starting up it asks again by itself, for as long as that should take.

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatBody, ReplyEvent, ToolUse } from "@/lib/pantheon";
import { uid } from "@/lib/utils";
import type { Answered } from "./chats";

/** What a reply is doing: waiting for the model to wake up, or for a GPU; thinking out loud; using a tool; writing. */
export type Stage = "waking" | "waiting" | "thinking" | "solving" | "writing";
export type Live = { stage: Stage; model: string; text: string; reasoning: string; tools: ToolUse[]; began: number; thought?: number };

const ASK_AGAIN_MS = 8_000;
const WAKE_MS = 10 * 60_000;
/** the page is redrawn with what's arrived at most this often */
const SHOW_EVERY_MS = 40;

async function* events(res: Response): AsyncGenerator<ReplyEvent> {
  // a refusal is one piece of JSON; a reply is a line for each event
  if (!res.headers.get("content-type")?.includes("ndjson")) return yield (await res.json()) as ReplyEvent;
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (value) buf += value;
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const l of lines) if (l) yield JSON.parse(l) as ReplyEvent;
    if (done) return;
  }
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

export function useReply() {
  const [live, setLive] = useState<Live | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  /** Stops the reply being written. What there is of it is kept. */
  const stop = useCallback(() => running.current?.abort(), []);

  /** Asks, and hands back the finished message: with what was written so far if it was stopped, or an error. */
  const ask = useCallback(async (body: ChatBody): Promise<Answered> => {
    running.current?.abort();
    const mine = new AbortController();
    running.current = mine;
    const now: Live = { stage: "waiting", model: body.model, text: "", reasoning: "", tools: [], began: Date.now() };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = (soon = false) => {
      if (running.current !== mine) return;
      if (!soon) return setLive({ ...now });
      timer ??= setTimeout(() => {
        timer = undefined;
        if (running.current === mine) setLive({ ...now });
      }, SHOW_EVERY_MS);
    };
    const message = (more: Partial<Answered>): Answered => ({ id: uid(), role: "assistant", model: body.model, text: now.text, reasoning: now.reasoning, thought: now.thought, ...(now.tools.length && { tools: now.tools }), ...more });
    let thinkingSince = 0;
    let loadedAt = 0;
    let writingSince = 0; // from its first word, so its speed doesn't count the wait for a GPU
    const doneThinking = () => {
      if (thinkingSince && now.thought === undefined) now.thought = (Date.now() - thinkingSince) / 1000;
    };
    show();

    const once = async (): Promise<Answered | "again"> => {
      const res = await fetch("/pantheon/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: mine.signal });
      for await (const e of events(res)) {
        if (e.type === "start") {
          now.stage = "waiting";
          show();
        } else if (e.type === "loaded") {
          loadedAt = Date.now();
        } else if (e.type === "tool") {
          // asking for it took writing too, which isn't shown
          writingSince ||= loadedAt;
          now.stage = "solving";
          now.tools = [...now.tools, e.tool];
          show();
        } else if (e.type === "reasoning") {
          writingSince ||= thinkingSince ||= Date.now();
          now.stage = "thinking";
          now.reasoning += e.text;
          show(true);
        } else if (e.type === "text") {
          doneThinking();
          writingSince ||= Date.now();
          now.stage = "writing";
          now.text += e.text;
          show(true);
        } else if (e.type === "done") {
          doneThinking();
          return message({ text: e.text, reasoning: e.reasoning, ...(e.tools.length && { tools: e.tools }), finish: e.finish, tokens: e.tokens, seconds: writingSince && (Date.now() - writingSince) / 1000, thought: e.reasoning ? now.thought : undefined });
        } else if (e.type === "error") {
          if (e.error === "waking") return "again";
          return message({ error: { why: e.error, message: e.message } });
        }
      }
      return message({ error: { why: "failed", message: "The reply was cut off. Try again." } });
    };

    try {
      for (;;) {
        const got = await once();
        if (got !== "again") return got;
        if (Date.now() - now.began > WAKE_MS) return message({ error: { why: "waking", message: "It's taking longer than usual to start up. Try again in a few minutes." } });
        now.stage = "waking";
        show();
        await pause(ASK_AGAIN_MS, mine.signal);
        if (mine.signal.aborted) return message({ finish: "stopped" });
      }
    } catch {
      doneThinking();
      if (mine.signal.aborted) return message({ finish: "stopped" });
      return message({ error: { why: "failed", message: "Couldn't reach the Playground. Check your connection and try again." } });
    } finally {
      clearTimeout(timer);
      if (running.current === mine) {
        running.current = null;
        setLive(null);
      }
    }
  }, []);

  return { live, ask, stop };
}
