"use client";

import { useCallback, useRef, useState } from "react";
import type { ChatEvent, ChatTurn } from "./chat-protocol";
import type { EndReason } from "./safety";
import { widgetForCalls, type WidgetSpec } from "./tool-widgets";
import { uid } from "./utils";
import { isWakeUp, WAKE_UP } from "./easter-egg";
import { profile } from "./portfolio";

export type StepStatus = "running" | "done" | "cancelled";

export type Step = {
  id: string;
  name: string;
  args: Record<string, unknown>;
  label: string;
  doneLabel: string;
  meta: string;
  result: unknown;
  status: StepStatus;
  ms?: number;
};

export type Phase = "thinking" | "tools" | "streaming" | "done";

/** image: a photo sent with the message (a JPEG data URL), for Stallion */
export type UserMessage = { id: string; role: "user"; text: string; image?: string };

export type AssistantMessage = {
  id: string;
  role: "assistant";
  phase: Phase;
  steps: Step[];
  text: string;
  widget?: WidgetSpec;
  showWidget: boolean;
  followUps: string[];
  stopped?: boolean;
  /** shown instead of an answer when the request failed */
  error?: string;
  /** the answer was saved ahead of time rather than generated */
  saved?: boolean;
  /** the hidden "wake up" reply (lib/easter-egg.ts) */
  egg?: boolean;
  /** replaces "Thinking…" while it works */
  status?: string;
  /** timings (ms since epoch) for the "generated in" stat */
  startedAt: number;
  firstTokenAt?: number;
  finishedAt?: number;
};

export type Message = UserMessage | AssistantMessage;

export type Session = {
  id: string;
  title: string;
  messages: Message[];
  createdAt: number;
  /** set once the AI calls end_conversation; the chat is then read-only */
  ended?: { reason: EndReason; at: number };
};

type Token = { cancelled: boolean; sessionId: string; messageId: string; abort: AbortController };

/**
 * Groq can send a whole answer in half a second, which is too quick to see Bloom think and write.
 * So nothing leaves "thinking" for a moment, and the text is let out at a steady pace (faster when
 * a lot is waiting). The "generated in" timings still record the network's real speed.
 */
const PACE = { thinkMs: 900, wordsPerSecond: 22, drainWithinS: 2.5 };

const newAssistant = (): AssistantMessage => ({
  id: uid(),
  role: "assistant",
  phase: "thinking",
  steps: [],
  text: "",
  showWidget: false,
  followUps: [],
  startedAt: Date.now(),
});

/** The conversation as the model sees it: plain user and assistant text. A message that came with
 *  a photo starts "[photo]" (only the latest photo itself is sent, for Stallion). */
function toTurns(messages: Message[]): ChatTurn[] {
  const turns: ChatTurn[] = [];
  for (const m of messages) {
    if (m.role === "user") turns.push({ role: "user", content: m.image ? `[photo] ${m.text}`.trim() : m.text });
    else if (m.text && !m.error) turns.push({ role: "assistant", content: m.text });
  }
  return turns;
}

export function useChat() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const tokenRef = useRef<Token | null>(null);

  const active = sessions.find((s) => s.id === activeId) ?? null;

  const patchSession = useCallback((sessionId: string, fn: (s: Session) => Session) => {
    setSessions((ss) => ss.map((s) => (s.id === sessionId ? fn(s) : s)));
  }, []);

  const patchMessage = useCallback(
    (sessionId: string, messageId: string, fn: (m: AssistantMessage) => AssistantMessage) => {
      patchSession(sessionId, (s) => ({
        ...s,
        messages: s.messages.map((m) => (m.id === messageId && m.role === "assistant" ? fn(m) : m)),
      }));
    },
    [patchSession],
  );

  // Streams one answer from /api/chat (see app/api/chat/route.ts).
  const run = useCallback(
    async (sessionId: string, messageId: string, history: ChatTurn[], live = false, image?: string) => {
      const token: Token = { cancelled: false, sessionId, messageId, abort: new AbortController() };
      tokenRef.current = token;
      setBusy(true);
      const patch = (fn: (m: AssistantMessage) => AssistantMessage) => patchMessage(sessionId, messageId, fn);
      const release = () => {
        if (tokenRef.current === token) {
          tokenRef.current = null;
          setBusy(false);
        }
      };
      const fail = (error: string) => {
        if (token.cancelled) return;
        showAll();
        patch((m) => ({ ...m, phase: "done", error, finishedAt: Date.now(), firstTokenAt }));
        release();
      };

      // Updates that would end "thinking" wait until Bloom has thought for PACE.thinkMs, in order.
      let thought = false;
      const held: (() => void)[] = [];
      const afterThinking = (fn: () => void) => (thought ? fn() : held.push(fn));
      const doneThinking = () => {
        clearTimeout(thinkTimer);
        thought = true;
        const ready = held.splice(0);
        if (!token.cancelled) ready.forEach((fn) => fn()); // a stopped reply keeps what it had
      };

      // The text: everything received, and how much of it is on screen. Whole words are let out each
      // frame at the pace, never part of one.
      let text = "";
      let shown = 0;
      let credit = 0; // words we may show, built up over time
      let finished = false;
      let frame = 0;
      let last = 0;
      let firstTokenAt: number | undefined;
      let drained = () => {};
      const allShown = new Promise<void>((resolve) => (drained = resolve));
      const aborted = new Promise<void>((resolve) => token.abort.signal.addEventListener("abort", () => resolve(), { once: true }));

      const schedule = () => {
        if (thought && !frame && !token.cancelled) frame = requestAnimationFrame(pump);
      };
      const pump = (ms: number) => {
        frame = 0;
        if (token.cancelled) return;
        const dt = last ? Math.min(0.1, (ms - last) / 1000) : 1 / 60;
        last = ms;
        const waiting = text.slice(shown).match(/\s*\S+\s*/g) ?? [];
        // the last word may still be arriving
        if (!finished && waiting.length && !/\s$/.test(waiting[waiting.length - 1])) waiting.pop();
        credit = Math.min(credit + Math.max(PACE.wordsPerSecond, waiting.length / PACE.drainWithinS) * dt, Math.max(1, waiting.length));
        const n = Math.floor(credit);
        if (n) {
          credit -= n;
          shown += waiting.slice(0, n).join("").length;
          if (finished && !waiting.slice(n).length) shown = text.length; // trailing spaces
          const t = text.slice(0, shown);
          patch((m) => ({ ...m, phase: "streaming", text: t }));
        } else if (finished && !waiting.length) shown = text.length;
        if (shown < text.length) schedule();
        else {
          last = 0;
          if (finished) drained();
        }
      };
      const thinkTimer = setTimeout(() => {
        doneThinking();
        schedule();
      }, PACE.thinkMs);
      // shows everything received at once (when it fails part way)
      const showAll = () => {
        cancelAnimationFrame(frame);
        doneThinking();
        shown = text.length;
        const t = text;
        if (t) patch((m) => ({ ...m, text: t }));
      };

      const calls: { id: string; name: string; args: Record<string, unknown>; result?: unknown }[] = [];
      let followUps: string[] = [];
      let saved = false;

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ conversationId: sessionId, messages: history, ...(live && { live }), ...(image && { image }) }),
          signal: token.abort.signal,
        });

        if (!res.ok || !res.body) {
          const j = await res.json().catch(() => ({}));
          if (j.ended) patchSession(sessionId, (s) => ({ ...s, ended: { reason: j.ended, at: Date.now() } }));
          return fail(j.error ?? "Something went wrong getting an answer. Please try again.");
        }

        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buf = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done || token.cancelled) break;
          buf += value;
          const lines = buf.split("\n");
          buf = lines.pop() ?? "";
          for (const line of lines) {
            if (!line.trim()) continue;
            const e = JSON.parse(line) as ChatEvent;
            switch (e.type) {
              case "tool_start": {
                calls.push({ id: e.id, name: e.name, args: e.args });
                const step: Step = { id: e.id || uid(), name: e.name, args: e.args, label: e.label, doneLabel: e.doneLabel, meta: "", result: null, status: "running" };
                afterThinking(() => patch((m) => ({ ...m, phase: m.phase === "streaming" ? "streaming" : "tools", steps: [...m.steps, step] })));
                break;
              }
              case "tool_end":
                for (const c of calls) if (c.id === e.id) c.result = e.result;
                afterThinking(() =>
                  patch((m) => ({
                    ...m,
                    steps: m.steps.map((s) => (s.id === e.id ? { ...s, status: "done", meta: e.meta, result: e.result, ms: e.ms } : s)),
                  })),
                );
                break;
              case "text":
                text += e.delta;
                firstTokenAt ??= Date.now();
                schedule();
                break;
              case "rewind":
                text = text.slice(0, e.length);
                if (shown > text.length) {
                  shown = text.length;
                  const t = text;
                  patch((m) => ({ ...m, text: t }));
                }
                schedule();
                break;
              case "ended":
                // locks the chat right away, so stopping the reply can't undo it
                patchSession(sessionId, (s) => ({ ...s, ended: { reason: e.reason, at: Date.now() } }));
                break;
              case "done":
                followUps = e.followUps;
                saved = !!e.saved;
                break;
              case "error":
                return fail(e.message);
            }
          }
        }
      } catch {
        return fail(`Couldn't reach ${profile.agent}. Check your connection and try again.`);
      }
      if (token.cancelled) return;

      // the network is done; wait for the rest of the text to be let out
      const finishedAt = Date.now();
      finished = true;
      schedule();
      await Promise.race([allShown, aborted]);
      if (token.cancelled) return;

      // the card is decided by which tools ran, not by the text
      let widget = widgetForCalls(calls);
      if (widget?.type === "detection") widget = { ...widget, image };
      patch((m) => ({
        ...m,
        phase: "done",
        widget,
        showWidget: !!widget,
        followUps,
        saved,
        firstTokenAt,
        finishedAt,
        text: m.text || (widget ? "" : "I couldn't come up with an answer to that. Try asking another way."),
      }));
      release();
    },
    [patchMessage, patchSession],
  );

  // The hidden "wake up" reply: played on the page, a few words at a time, like a saved answer.
  const wakeUp = useCallback(
    (sessionId: string, messageId: string) => {
      const token: Token = { cancelled: false, sessionId, messageId, abort: new AbortController() };
      tokenRef.current = token;
      setBusy(true);
      const patch = (fn: (m: AssistantMessage) => AssistantMessage) => {
        if (!token.cancelled) patchMessage(sessionId, messageId, fn);
      };
      const [booting, online] = WAKE_UP.boot;
      const words = WAKE_UP.reply.split(/(?<=\s)/);
      patch((m) => ({ ...m, egg: true, status: booting }));
      setTimeout(() => patch((m) => ({ ...m, status: online })), 1100);
      words.forEach((_, i) =>
        setTimeout(
          () =>
            patch((m) => ({
              ...m,
              phase: "streaming",
              text: words.slice(0, i + 1).join(""),
              firstTokenAt: m.firstTokenAt ?? Date.now(),
            })),
          2000 + i * 45,
        ),
      );
      setTimeout(() => {
        patch((m) => ({ ...m, phase: "done", saved: true, followUps: WAKE_UP.followUps, finishedAt: Date.now() }));
        if (tokenRef.current === token) {
          tokenRef.current = null;
          setBusy(false);
        }
      }, 2000 + words.length * 45 + 100);
    },
    [patchMessage],
  );

  const send = useCallback(
    (raw: string, opts?: { newSession?: boolean; image?: string }) => {
      const text = raw.trim();
      const image = opts?.image;
      // tokenRef (not `busy`) so callers can stop() and send() in the same tick
      if ((!text && !image) || tokenRef.current) return;

      let sessionId = opts?.newSession ? null : activeId;
      const current = sessionId ? sessions.find((s) => s.id === sessionId) : undefined;
      if (current?.ended) return;

      const user: UserMessage = { id: uid(), role: "user", text, ...(image && { image }) };
      const assistant = newAssistant();
      const history = toTurns([...(current?.messages ?? []), user]);

      if (!sessionId || !current) {
        sessionId = uid();
        const title = !text ? "Photo for Stallion" : text.length > 42 ? text.slice(0, 42).trimEnd() + "…" : text;
        setSessions((ss) => [{ id: sessionId!, title, messages: [user, assistant], createdAt: Date.now() }, ...ss]);
        setActiveId(sessionId);
      } else {
        patchSession(sessionId, (s) => ({
          ...s,
          // follow-up chips only make sense on the latest answer
          messages: [...s.messages.map((m) => (m.role === "assistant" ? { ...m, followUps: [] } : m)), user, assistant],
        }));
      }
      if (isWakeUp(text) && !image) wakeUp(sessionId, assistant.id);
      else void run(sessionId, assistant.id, history, false, image);
    },
    [activeId, sessions, run, wakeUp, patchSession],
  );

  const stop = useCallback(() => {
    const token = tokenRef.current;
    if (!token) return;
    token.cancelled = true;
    token.abort.abort();
    tokenRef.current = null;
    setBusy(false);
    patchMessage(token.sessionId, token.messageId, (m) => ({
      ...m,
      phase: "done",
      stopped: true,
      followUps: [],
      finishedAt: m.finishedAt ?? Date.now(),
      steps: m.steps.map((s) => (s.status === "running" ? { ...s, status: "cancelled" } : s)),
    }));
  }, [patchMessage]);

  const regenerate = useCallback(
    (messageId: string) => {
      if (tokenRef.current || !active || active.ended) return;
      const idx = active.messages.findIndex((m) => m.id === messageId);
      if (idx < 0 || active.messages[idx].role !== "assistant") return;
      const before = active.messages.slice(0, idx);
      const history = toTurns(before);
      if (history.at(-1)?.role !== "user") return;
      const asked = before.at(-1);
      const image = asked?.role === "user" ? asked.image : undefined;
      const fresh = newAssistant();
      const sid = active.id;
      patchSession(sid, (s) => ({ ...s, messages: s.messages.map((m) => (m.id === messageId ? fresh : m)) }));
      // a fresh answer from the AI, even if the one being replaced was saved
      if (isWakeUp(history.at(-1)!.content)) wakeUp(sid, fresh.id);
      else void run(sid, fresh.id, history, true, image);
    },
    [active, run, wakeUp, patchSession],
  );

  const newChat = useCallback(() => {
    stop();
    setActiveId(null);
  }, [stop]);

  const selectChat = useCallback(
    (id: string) => {
      stop();
      setActiveId(id);
    },
    [stop],
  );

  const deleteChat = useCallback(
    (id: string) => {
      stop();
      setSessions((ss) => ss.filter((s) => s.id !== id));
      setActiveId((a) => (a === id ? null : a));
    },
    [stop],
  );

  return { sessions, active, activeId, busy, send, stop, regenerate, newChat, selectChat, deleteChat };
}

export type ChatStore = ReturnType<typeof useChat>;
