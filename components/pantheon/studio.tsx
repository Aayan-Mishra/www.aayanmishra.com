"use client";

// Pantheon Playground: talk to Athena, Atlas, and whatever comes next. This holds the chat that's open, the draft,
// the model and the settings, and lays out the sidebar, the conversation and the settings panel round them.

import { CircleDashed, Code, MessageCircleDashed, PanelLeft, PanelRight, PenLine, Sigma } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Agree } from "@/components/playground/agree";
import { LIMITS, SETTINGS, type Settings, type Turn } from "@/lib/pantheon";
import type { Listed, Today } from "@/lib/server/pantheon";
import type { Viewer } from "@/lib/server/playground-access";
import { cn, uid } from "@/lib/utils";
import { sent, titleOf, useChats, type Chat, type Message } from "./chats";
import { Composer, type Draft } from "./composer";
import { Messages } from "./messages";
import { ModelLogo } from "./model-logo";
import { SettingsPanel } from "./settings";
import { iconButton, Sidebar } from "./sidebar";
import { useReply } from "./use-reply";

const EMPTY: Draft = { text: "", files: [] };

const STARTS = [
  { label: "Work through a maths problem", Icon: Sigma, text: "Work through this step by step: " },
  { label: "Write or edit something", Icon: PenLine, text: "Help me write " },
  { label: "Explain some code", Icon: Code, text: "Explain what this code does, line by line:\n\n" },
];

/** What's sent of a conversation: as many of the latest messages as fit, starting with one of the person's. */
function turnsOf(messages: Message[]): Turn[] {
  const all = messages.map((m): Turn => ({ role: m.role, content: m.role === "user" ? sent(m) : m.text })).filter((t) => t.content.trim());
  const out: Turn[] = [];
  let size = 0;
  for (const t of all.reverse()) {
    const content = t.content.slice(0, LIMITS.message);
    size += content.length;
    if (out.length && (size > LIMITS.conversation || out.length >= LIMITS.turns)) break;
    // a question that never got an answer goes in with the one after it, so the two sides still take turns
    const next = out.at(-1);
    if (next?.role === t.role && content.length + next.content.length + 2 <= LIMITS.message) next.content = `${content}\n\n${next.content}`;
    else out.push({ ...t, content });
  }
  out.reverse();
  while (out.length > 1 && out[0].role !== "user") out.shift();
  return out;
}

export function Pantheon({ viewer, person, agreed: agreedAlready, models: listed, today: todayAtFirst }: { viewer: Viewer; /** a key for their chats in this browser */ person: string; agreed: boolean; models: Listed[]; today: Today }) {
  const [agreed, setAgreed] = useState(agreedAlready);
  const [models, setModels] = useState(listed);
  const [today, setToday] = useState(todayAtFirst);
  const [picked, setPicked] = useState(listed[0].id);
  const [settings, setSettings] = useState<Settings>(SETTINGS);
  const [chat, setChat] = useState<Chat | null>(null);
  const [secret, setSecret] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [wide, setWide] = useState(true); // the sidebar, on a computer
  const [drawer, setDrawer] = useState(false); // and on a phone
  const [panel, setPanel] = useState(false);
  const { chats, save, remove, clear } = useChats(person);
  const { live, ask, stop } = useReply();
  const box = useRef<HTMLTextAreaElement>(null);
  const model = models.find((m) => m.id === picked) ?? models[0];
  const nameOf = useCallback((id: string) => models.find((m) => m.id === id)?.name ?? id, [models]);

  // --- Which models are ready, and what's left of today ---
  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/pantheon/chat");
      if (!res.ok) return;
      const now = (await res.json()) as { models: Listed[]; today: Today };
      setModels(now.models);
      setToday(now.today);
    } catch {}
  }, []);
  const starting = models.some((m) => m.stage === "starting");
  useEffect(() => {
    if (!agreed || !starting) return;
    const t = setInterval(() => !document.hidden && void refresh(), 10_000);
    return () => clearInterval(t);
  }, [agreed, starting, refresh]);

  // --- Talking ---
  // the chat on screen now, for a reply that ends after someone has moved to another one
  const showing = useRef<string | null>(null);
  const show = useCallback((c: Chat | null) => {
    showing.current = c?.id ?? null;
    setChat(c);
  }, []);

  const answer = useCallback(
    async (asked: Chat, hidden: boolean) => {
      show(asked);
      if (!hidden) save(asked);
      const m = await ask({ model: asked.model, messages: turnsOf(asked.messages), settings });
      // stopped before it wrote anything: there's nothing to keep
      const done: Chat = m.finish === "stopped" && !m.text && !m.reasoning ? asked : { ...asked, updated: Date.now(), messages: [...asked.messages, m] };
      if (!hidden) save(done);
      if (showing.current === asked.id) setChat(done);
      void refresh();
    },
    [ask, save, settings, show, refresh],
  );

  const send = (d: Draft) => {
    if (live || !(d.text.trim() || d.files.length)) return;
    const q: Message = { id: uid(), role: "user", text: d.text.trim(), ...(d.files.length && { files: d.files }) };
    setDraft(EMPTY);
    const base: Chat = chat ?? { id: crypto.randomUUID(), title: titleOf(q), model: model.id, updated: 0, messages: [] };
    void answer({ ...base, model: model.id, updated: Date.now(), messages: [...base.messages, q] }, secret);
  };

  const again = () => {
    if (!chat || live) return;
    const messages = chat.messages.at(-1)?.role === "assistant" ? chat.messages.slice(0, -1) : chat.messages;
    if (messages.length) void answer({ ...chat, model: model.id, updated: Date.now(), messages }, secret);
  };

  const fresh = useCallback(
    (hidden = false) => {
      stop();
      show(null);
      setSecret(hidden);
      setDrawer(false);
      box.current?.focus();
    },
    [stop, show],
  );

  const open = (id: string) => {
    const c = chats.find((x) => x.id === id);
    if (!c) return;
    if (c.id !== chat?.id) stop();
    show(c);
    setSecret(false);
    setDrawer(false);
    if (models.some((m) => m.id === c.model)) setPicked(c.model);
  };

  // --- Keeping the end of a reply in view, unless someone has scrolled up to read ---
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const scrolled = useRef(0);
  const chatId = chat?.id;
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    following.current = true;
    // it grows as a reply is written, when maths is drawn, and when a panel opens beside it
    const seen = new ResizeObserver(() => {
      if (following.current) el.scrollTop = el.scrollHeight;
    });
    seen.observe(el);
    for (const child of el.children) seen.observe(child);
    return () => seen.disconnect();
  }, [chatId]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      if (e.key.toLowerCase() === "b") {
        e.preventDefault();
        setWide((w) => !w);
      }
      if (e.key.toLowerCase() === "o" && e.shiftKey) {
        e.preventDefault();
        fresh();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [fresh]);

  const sidebar = (onHide: () => void) => (
    <Sidebar
      viewer={viewer}
      chats={chats}
      open={chat?.id ?? null}
      onOpen={open}
      onNew={() => fresh()}
      onRemove={(id) => {
        if (id === chat?.id) fresh();
        remove(id);
      }}
      onClear={() => {
        fresh();
        clear();
      }}
      today={today}
      onHide={onHide}
    />
  );

  const composer = (
    <Composer
      draft={draft}
      onDraft={setDraft}
      models={models}
      model={model}
      onModel={setPicked}
      busy={!!live}
      onSend={(d) => {
        following.current = true;
        send(d);
      }}
      onStop={stop}
      box={box}
    />
  );
  // a chat that's just been stopped with nothing written still shows its question
  const talking = !!chat && (chat.messages.length > 0 || !!live);
  const unanswered = !live && chat?.messages.at(-1)?.role === "user";
  const latest = useMemo(() => chat?.messages ?? [], [chat]);

  return (
    <div className="flex h-dvh overflow-hidden bg-background text-foreground">
      <h1 className="sr-only">Pantheon Playground</h1>
      {wide && <aside className="hidden shrink-0 border-r border-border md:block">{sidebar(() => setWide(false))}</aside>}
      {drawer && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button type="button" aria-label="Close the menu" onClick={() => setDrawer(false)} className="absolute inset-0 bg-black/50" />
          <aside className="absolute inset-y-0 left-0 border-r border-border shadow-2xl">{sidebar(() => setDrawer(false))}</aside>
        </div>
      )}

      <div className="relative flex min-w-0 flex-1">
        <main className="flex min-w-0 flex-1 flex-col">
          <header className="flex h-14 shrink-0 items-center gap-1 px-3">
            <button type="button" aria-label="Show the sidebar" title="Show the sidebar" onClick={() => setDrawer(true)} className={cn(iconButton, "md:hidden")}>
              <PanelLeft className="size-[18px]" />
            </button>
            {!wide && (
              <button type="button" aria-label="Show the sidebar" title="Show the sidebar" onClick={() => setWide(true)} className={cn(iconButton, "hidden md:grid")}>
                <PanelLeft className="size-[18px]" />
              </button>
            )}
            <button
              type="button"
              aria-pressed={secret}
              title={secret ? "Leave the private chat" : "Start a chat that isn't saved"}
              onClick={() => fresh(!secret)}
              className={cn("ml-auto flex h-9 items-center gap-2 rounded-lg px-3 text-sm transition-colors", secret ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}
            >
              <CircleDashed className="size-[18px]" /> Private
            </button>
            <button type="button" aria-label="Settings" title="Settings" aria-pressed={panel} onClick={() => setPanel((p) => !p)} className={cn(iconButton, panel && "bg-muted text-foreground")}>
              <PanelRight className="size-[18px]" />
            </button>
          </header>

          {talking ? (
            <>
              <div
                ref={scroller}
                onScroll={(e) => {
                  // only scrolling up stops it following: a burst of text also leaves the end out of view for a moment
                  const el = e.currentTarget;
                  if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) following.current = true;
                  else if (el.scrollTop < scrolled.current) following.current = false;
                  scrolled.current = el.scrollTop;
                }}
                className="scroll-thin min-h-0 flex-1 overflow-y-auto"
              >
                <Messages messages={latest} live={live} nameOf={nameOf} onAgain={again} onMore={() => send({ text: "Keep going from exactly where you stopped.", files: [] })} />
                {unanswered && (
                  <p className="mx-auto -mt-4 max-w-3xl px-4 pb-8 text-right text-sm text-subtle sm:px-6">
                    No reply yet.{" "}
                    <button type="button" onClick={again} className="underline underline-offset-2 hover:text-foreground">
                      Ask again
                    </button>
                  </p>
                )}
              </div>
              <div className="mx-auto w-full max-w-3xl shrink-0 px-3 pb-3 sm:px-6">
                {composer}
                <p className="pt-2 text-center text-xs text-subtle">These models make mistakes. Check anything that matters.</p>
              </div>
            </>
          ) : (
            <div className="scroll-thin flex min-h-0 flex-1 flex-col overflow-y-auto px-3 sm:px-6">
              <div className="mx-auto my-auto w-full max-w-3xl py-8 sm:pb-24">
                <ModelLogo id={model.id} className="mx-auto mb-5 size-12" />
                <h2 className="text-center text-2xl font-medium tracking-tight sm:text-[32px]">{secret ? "Just between us" : "What are we working on?"}</h2>
                {secret && (
                  <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-sm text-muted-foreground">
                    <MessageCircleDashed className="size-4 shrink-0" /> This chat isn&apos;t saved, and it&apos;s gone when you leave it.
                  </p>
                )}
                <div className="mt-7">{composer}</div>
                <div className="mt-3 flex flex-col items-start">
                  {STARTS.map(({ label, Icon, text }) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => {
                        setDraft((d) => ({ ...d, text }));
                        box.current?.focus();
                      }}
                      className="flex items-center gap-4 rounded-xl px-4 py-3 text-[15px] text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                    >
                      <Icon className="size-[18px]" /> {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </main>
        {panel && <SettingsPanel settings={settings} onSettings={setSettings} model={model} onClose={() => setPanel(false)} />}
      </div>
      {!agreed && <Agree name="Pantheon Playground" onAgreed={() => setAgreed(true)} />}
    </div>
  );
}
