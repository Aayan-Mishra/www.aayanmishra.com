// What the browser sends to /api/chat and the events it streams back (one JSON object per line).
import type { EndReason } from "./safety";

export type ChatTurn = { role: "user" | "assistant"; content: string };

export type ChatRequest = {
  conversationId: string;
  messages: ChatTurn[];
  /** always ask the AI, even for a suggested question (used by "regenerate") */
  live?: boolean;
  /** a photo sent with the latest message, as a JPEG data URL, for Stallion to look at */
  image?: string;
};

/** One thing Stallion found, with its box as fractions (0–1) of the photo's width and height. */
export type Detection = { label: string; confidence: number; box: [x1: number, y1: number, x2: number, y2: number] };

/** What a Stallion run sends back to the browser (the run_stallion step's result). */
export type StallionResult =
  | { model: string; detections: Detection[]; width: number; height: number; inferenceMs: number | null }
  | { error: string };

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
  /** a photo's data URL; the browser shrinks photos to fit well inside this */
  imageChars: 1_500_000,
};

/** The data URLs the server accepts as a photo. */
export const IMAGE_DATA_URL = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
