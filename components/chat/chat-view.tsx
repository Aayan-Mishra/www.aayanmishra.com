"use client";

import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import { ArrowDown, ArrowUpRight, Briefcase, Cpu, FolderGit2, Hammer, Plus, ShieldX } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ImageInputError, prepareImage } from "@/lib/image-input";
import { starterPrompts } from "@/lib/starters";
import { profile } from "@/lib/portfolio";
import { endReasonCopy, type EndReason } from "@/lib/safety";
import type { ChatStore, Session } from "@/lib/use-chat";
import { Mark } from "../ui/mark";
import { BlurFade, TextReveal, ease } from "../ui/primitives";
import { Composer } from "./composer";
import { AssistantTurn, UserBubble } from "./message";

const starterIcons = { hammer: Hammer, folder: FolderGit2, briefcase: Briefcase, cpu: Cpu };

export function ChatView({ chat }: { chat: ChatStore }) {
  const [input, setInput] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const session = chat.active;
  const empty = !session || session.messages.length === 0;

  // a photo problem clears itself after a few seconds
  useEffect(() => {
    if (!photoError) return;
    const t = setTimeout(() => setPhotoError(null), 5000);
    return () => clearTimeout(t);
  }, [photoError]);

  const addPhoto = async (file: Blob) => {
    try {
      const { dataUrl } = await prepareImage(file);
      setPhoto(dataUrl);
      setPhotoError(null);
    } catch (err) {
      setPhoto(null);
      setPhotoError(err instanceof ImageInputError ? err.message : "That photo couldn't be opened. Try a JPEG or PNG.");
    }
  };
  const addSample = async (src: string) => {
    try {
      await addPhoto(await fetch(src).then((r) => r.blob()));
    } catch {
      setPhotoError("The sample photo couldn't be loaded. Try again.");
    }
  };

  const submit = (text = input) => {
    if ((!text.trim() && !photo) || chat.busy || session?.ended) return;
    chat.send(text, photo ? { image: photo } : undefined);
    setInput("");
    setPhoto(null);
  };

  const composer = (
    <Composer
      value={input}
      onChange={setInput}
      onSubmit={() => submit()}
      onStop={chat.stop}
      busy={chat.busy}
      photo={photo}
      photoError={photoError}
      onPhoto={addPhoto}
      onSample={addSample}
      onClearPhoto={() => setPhoto(null)}
      autoFocus
    />
  );

  return (
    <LayoutGroup>
      <div className="relative flex h-full flex-col">
        {empty ? (
          <div className="relative flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 pt-10 pb-[12vh]">
            <div className="dot-grid pointer-events-none absolute inset-0" />
            <div className="relative z-10 flex w-full max-w-2xl flex-col items-center">
              <BlurFade className="relative mb-6">
                <img src={profile.avatar} alt="" className="size-16 rounded-full object-cover ring-1 ring-border" />
                <motion.span
                  initial={{ scale: 0, rotate: -45 }}
                  animate={{ scale: 1, rotate: 0 }}
                  transition={{ type: "spring", bounce: 0.5, delay: 0.35 }}
                  className="absolute -right-1 -bottom-1 grid size-6 place-items-center rounded-full bg-accent text-accent-foreground ring-[3px] ring-background"
                >
                  <Mark state="ambient" follow className="size-4" />
                </motion.span>
              </BlurFade>

              <h1 className="text-center text-3xl font-semibold tracking-tight text-balance sm:text-[2.5rem] sm:leading-[1.1]">
                <TextReveal text={`Hi, I'm ${profile.agent}, ${profile.firstName}'s Agent.`} delay={0.1} />
              </h1>
              <BlurFade delay={0.4}>
                <p className="mt-3 max-w-md text-center text-[15px] leading-6 text-muted-foreground">
                  Ask about his research, projects or experience. Answers come straight from his portfolio.
                </p>
              </BlurFade>

              <BlurFade delay={0.5} className="mt-8 w-full">
                {composer}
              </BlurFade>

              <div className="mt-4 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                {starterPrompts.map((p, i) => {
                  const Icon = starterIcons[p.icon];
                  return (
                    <BlurFade key={p.label} delay={0.6 + i * 0.06}>
                      <button
                        onClick={() => submit(p.label)}
                        className="group flex w-full items-center gap-3 rounded-xl border border-border bg-surface/50 px-3.5 py-3 text-left text-sm text-muted-foreground backdrop-blur-sm transition-[color,background-color,border-color] hover:border-border-strong hover:bg-surface hover:text-foreground"
                      >
                        <Icon className="size-4 shrink-0 text-subtle transition-colors group-hover:text-foreground" />
                        <span className="flex-1">{p.label}</span>
                        <ArrowUpRight className="size-4 -translate-x-1 text-subtle opacity-0 transition-all duration-200 group-hover:translate-x-0 group-hover:opacity-100" />
                      </button>
                    </BlurFade>
                  );
                })}
              </div>
              <BlurFade delay={0.9}>
                <p className="mt-6 text-xs text-subtle">
                  Press <kbd className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px]">/</kbd> to
                  type ·{" "}
                  <kbd className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px]">⌘B</kbd> to
                  toggle the sidebar
                </p>
              </BlurFade>
            </div>
          </div>
        ) : (
          <>
            <Thread
              key={session.id}
              session={session}
              onRegenerate={chat.regenerate}
              onFollowUp={(q) => submit(q)}
            />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-background from-60% to-transparent px-4 pt-10 pb-3">
              <div className="pointer-events-auto mx-auto w-full max-w-2xl">
                {session.ended ? <EndedNotice reason={session.ended.reason} onNewChat={chat.newChat} /> : composer}
                <p className="mt-2 text-center text-[11px] text-subtle">
                  Answers are AI-generated from Aayan&apos;s portfolio and may be imperfect.
                </p>
              </div>
            </div>
          </>
        )}
      </div>
    </LayoutGroup>
  );
}

/** Takes the composer's place (and morphs from it) once the AI has ended the chat. */
function EndedNotice({ reason, onNewChat }: { reason: EndReason; onNewChat: () => void }) {
  return (
    <motion.div
      layoutId="composer"
      transition={{ type: "spring", bounce: 0.12, duration: 0.6 }}
      style={{ borderRadius: 22 }}
      role="status"
      className="w-full border border-border bg-surface"
    >
      <motion.div
        initial={{ opacity: 0, filter: "blur(4px)" }}
        animate={{ opacity: 1, filter: "blur(0px)" }}
        transition={{ duration: 0.4, delay: 0.15, ease }}
        className="flex items-center gap-3 px-4 py-3.5"
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
          <ShieldX className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">This chat has ended</p>
          <p className="text-xs leading-5 text-muted-foreground">{endReasonCopy[reason]}</p>
        </div>
        <button
          onClick={onNewChat}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-accent px-3.5 py-2 text-sm font-medium text-accent-foreground transition-opacity hover:opacity-90"
        >
          <Plus className="size-4" />
          New chat
        </button>
      </motion.div>
    </motion.div>
  );
}

function Thread({
  session,
  onRegenerate,
  onFollowUp,
}: {
  session: Session;
  onRegenerate: (id: string) => void;
  onFollowUp: (q: string) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const still = useReducedMotion();
  const contentRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [atBottom, setAtBottom] = useState(true);
  const count = session.messages.length;
  const last = session.messages[count - 1];
  const showEnded = !!session.ended && last?.role === "assistant" && last.phase === "done";

  const toBottom = (behavior: ScrollBehavior = "auto") => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior });
  };

  // jump to the end when a thread opens
  useLayoutEffect(() => toBottom(), []);

  // a new turn always re-pins to the bottom
  useEffect(() => {
    stick.current = true;
    toBottom("smooth");
  }, [count]);

  // follow streaming content while pinned
  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const ro = new ResizeObserver(() => {
      if (stick.current) toBottom();
    });
    ro.observe(content);
    return () => ro.disconnect();
  }, []);

  // Only an upward scroll by the visitor unpins. Our own smooth scroll to a new
  // message passes through "not at the bottom" positions, and those mustn't count.
  const lastTop = useRef(0);
  const onScroll = () => {
    const el = scrollRef.current!;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 96;
    if (near) stick.current = true;
    else if (el.scrollTop < lastTop.current - 2) stick.current = false;
    lastTop.current = el.scrollTop;
    setAtBottom(near || stick.current);
  };

  // the hidden "wake up" reply dims the edges of the screen while the mark powers up
  const poweringUp = session.messages.some((m) => m.role === "assistant" && m.egg && m.phase === "thinking");

  return (
    <div className="relative min-h-0 flex-1">
      <AnimatePresence>
        {poweringUp && !still && (
          <motion.div
            aria-hidden
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.6 }}
            className="pointer-events-none fixed inset-0 z-30 bg-[radial-gradient(ellipse_at_center,transparent_35%,rgba(0,0,0,0.45))]"
          />
        )}
      </AnimatePresence>
      <div ref={scrollRef} onScroll={onScroll} className="scroll-thin h-full overflow-y-auto">
        <div ref={contentRef} className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 pt-8 pb-48">
          {session.messages.map((m, i) =>
            m.role === "user" ? (
              <UserBubble key={m.id} m={m} />
            ) : (
              <AssistantTurn
                key={m.id}
                m={m}
                isLast={i === session.messages.length - 1}
                onRegenerate={session.ended ? undefined : () => onRegenerate(m.id)}
                onFollowUp={onFollowUp}
              />
            ),
          )}
          {showEnded && (
            <motion.div
              initial={{ opacity: 0, y: 6, filter: "blur(4px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              transition={{ duration: 0.4, ease }}
              className="flex items-center gap-3 text-xs text-subtle"
            >
              <span className="h-px flex-1 bg-border" />
              <span className="inline-flex items-center gap-1.5">
                <ShieldX className="size-3.5" />
                Conversation ended by {profile.agent}
              </span>
              <span className="h-px flex-1 bg-border" />
            </motion.div>
          )}
        </div>
      </div>

      <AnimatePresence>
        {!atBottom && (
          <motion.button
            initial={{ opacity: 0, y: 8, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.9 }}
            transition={{ duration: 0.2 }}
            onClick={() => toBottom("smooth")}
            aria-label="Scroll to bottom"
            className="absolute bottom-40 left-1/2 z-10 grid size-8 -translate-x-1/2 place-items-center rounded-full border border-border bg-surface text-muted-foreground shadow-md transition-colors hover:text-foreground"
          >
            <ArrowDown className="size-4" />
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}
