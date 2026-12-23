"use client";

// The chats someone has in Pantheon Playground. They're kept in this browser only (localStorage), one entry each,
// under a key of the person's own, so two people sharing a browser don't see each other's and two tabs don't
// write over each other's. The site never stores them.

import { useCallback, useEffect, useState } from "react";
import type { Finish, ToolUse, Trouble } from "@/lib/pantheon";

export type TextFile = { name: string; text: string };
export type Asked = { id: string; role: "user"; text: string; files?: TextFile[] };
export type Answered = {
  id: string;
  role: "assistant";
  /** which model wrote it: a chat can change models part way */
  model: string;
  text: string;
  reasoning: string;
  /** seconds it spent thinking, for models that do */
  thought?: number;
  /** what it used on the way, such as a calculator */
  tools?: ToolUse[];
  finish?: Finish | "stopped";
  tokens?: number;
  /** seconds it spent writing, thinking included */
  seconds?: number;
  error?: { why: Trouble; message: string };
};
export type Message = Asked | Answered;
export type Chat = { id: string; title: string; model: string; updated: number; messages: Message[] };

const MOST = 100;

/** What the model is sent for a message: its files first, then what was typed. */
export const sent = (m: Asked) => [...(m.files ?? []).map((f) => `File: ${f.name}\n\n${f.text.trimEnd()}\n`), m.text].join("\n").trim();

export function titleOf(m: Asked) {
  const line = (m.text.trim() || m.files?.[0]?.name || "New chat").split("\n")[0].trim();
  return line.length > 60 ? `${line.slice(0, 57).trimEnd()}…` : line;
}

const isChat = (v: unknown): v is Chat => {
  const c = v as Chat | null;
  return !!c && typeof c.id === "string" && typeof c.title === "string" && typeof c.model === "string" && typeof c.updated === "number" && Array.isArray(c.messages);
};

function readAll(prefix: string): Chat[] {
  const out: Chat[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k?.startsWith(prefix)) continue;
      try {
        const c: unknown = JSON.parse(localStorage.getItem(k) ?? "");
        if (isChat(c)) out.push(c);
      } catch {}
    }
  } catch {}
  return out.sort((a, b) => b.updated - a.updated);
}

export function useChats(person: string) {
  const prefix = `pantheon:${person}:`;
  const [chats, setChats] = useState<Chat[]>([]);

  useEffect(() => {
    const read = () => setChats(readAll(prefix));
    read();
    // changed in another tab
    const other = (e: StorageEvent) => (e.key === null || e.key.startsWith(prefix)) && read();
    window.addEventListener("storage", other);
    return () => window.removeEventListener("storage", other);
  }, [prefix]);

  const save = useCallback(
    (chat: Chat) => {
      const all = [chat, ...readAll(prefix).filter((c) => c.id !== chat.id)];
      try {
        for (const old of all.splice(MOST)) localStorage.removeItem(prefix + old.id);
        // the browser's room for this is limited: make some by letting the oldest go
        for (;;) {
          try {
            localStorage.setItem(prefix + chat.id, JSON.stringify(chat));
            break;
          } catch {
            if (all.length < 2) break;
            localStorage.removeItem(prefix + all.pop()!.id);
          }
        }
      } catch {}
      setChats(all);
    },
    [prefix],
  );

  const remove = useCallback(
    (id: string) => {
      try {
        localStorage.removeItem(prefix + id);
      } catch {}
      setChats((cs) => cs.filter((c) => c.id !== id));
    },
    [prefix],
  );

  const clear = useCallback(() => {
    for (const c of readAll(prefix)) localStorage.removeItem(prefix + c.id);
    setChats([]);
  }, [prefix]);

  return { chats, save, remove, clear };
}
