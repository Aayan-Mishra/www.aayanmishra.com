// What the browser sends to /api/chat and the events it streams back (one JSON object per line).
import type { EndReason } from "./safety";

export type ChatTurn = { role: "user" | "assistant"; content: string };

export type ChatRequest = {
  conversationId: string;
  messages: ChatTurn[];
  /** always ask the AI, even for a suggested question (used by "regenerate") */
  live?: boolean;
};

export type ChatEvent =
  | { type: "tool_start"; id: string; name: string; args: Record<string, unknown>; label: string; doneLabel: string }
  | { type: "tool_end"; id: string; meta: string; result: unknown; ms: number }
  | { type: "text"; delta: string }
  /** cut the answer back to this many characters (text already sent turned out to be the model's thinking) */
  | { type: "rewind"; length: number }
  | { type: "ended"; reason: EndReason }
  /** saved: the answer was saved ahead of time (lib/server/saved-answers.ts), not generated */
  | { type: "done"; followUps: string[]; saved?: boolean }
  | { type: "error"; message: string };

/** Limits enforced by the server (and mirrored by the client so it doesn't send what will be refused). */
export const LIMITS = {
  messageChars: 1000,
  historyTurns: 20,
};
