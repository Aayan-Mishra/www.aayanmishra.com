"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { LayoutGrid, Mail, MessageSquare, NotebookPen, PanelLeft, Plus, ShieldX, X, Zap } from "lucide-react";
import type { ChatStore } from "@/lib/use-chat";
import { profile } from "@/lib/portfolio";
import { sections, type SectionId } from "@/lib/sections";
import { cn } from "@/lib/utils";
import { Mark } from "./ui/mark";
import { PantheonLogo } from "./pantheon/logo";
import { PlaygroundLogo } from "./playground/logo";
import { GithubIcon, HuggingFaceIcon, LinkedinIcon, RotatingRole, ThemeSwitch, ThemeToggle, XIcon } from "./ui/primitives";

/** "default" = the AI chat, "regular" = the classic scrolling portfolio */
export type Mode = "default" | "regular";

type Props = {
  mode: Mode;
  onModeChange: (m: Mode) => void;
  chat: ChatStore;
  activeSection: SectionId;
  onNavigate: (id: SectionId) => void;
  onCollapse?: () => void;
  onClose?: () => void;
};

const spring = { type: "spring", bounce: 0.18, duration: 0.5 } as const;

export function ModeSwitch({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  const options = [
    { id: "default" as const, label: "Bloom", icon: Mark },
    { id: "regular" as const, label: "Regular", icon: LayoutGrid },
  ];
  return (
    <div role="tablist" aria-label="View mode" className="relative grid grid-cols-2 rounded-xl bg-muted p-1 text-[13px]">
      {options.map((o) => {
        const active = mode === o.id;
        return (
          <button
            key={o.id}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.id)}
            className={cn(
              "relative z-10 flex items-center justify-center gap-1.5 rounded-lg py-1.5 font-medium transition-colors",
              active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {active && (
              <motion.span
                layoutId="mode-pill"
                transition={spring}
                className="absolute inset-0 -z-10 rounded-lg bg-surface shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-border"
              />
            )}
            <o.icon className="size-3.5" />
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function Socials({ className }: { className?: string }) {
  const items = [
    { href: profile.links.github, label: "GitHub", Icon: GithubIcon },
    { href: profile.links.x, label: "X", Icon: XIcon },
    { href: profile.links.linkedin, label: "LinkedIn", Icon: LinkedinIcon },
    { href: profile.links.huggingface, label: "Hugging Face", Icon: HuggingFaceIcon },
    { href: `mailto:${profile.links.email}`, label: "Email", Icon: Mail },
  ];
  return (
    <div className={cn("flex items-center gap-0.5", className)}>
      {items.map(({ href, label, Icon }) => (
        <a
          key={label}
          href={href}
          target="_blank"
          rel="noreferrer"
          aria-label={label}
          className="grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <Icon className="size-[15px]" />
        </a>
      ))}
    </div>
  );
}

/** Full-width sidebar content (desktop expanded + mobile drawer). */
export function SidebarPanel({ mode, onModeChange, chat, activeSection, onNavigate, onCollapse, onClose }: Props) {
  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex items-center gap-2.5 px-3 pt-3 pb-2 select-none">
        <img src={profile.avatar} alt="" className="size-9 rounded-full object-cover ring-1 ring-border" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm leading-5 font-medium">{profile.name}</p>
          <RotatingRole className="text-xs text-muted-foreground" />
        </div>
        {onCollapse && (
          <button
            onClick={onCollapse}
            aria-label="Collapse sidebar"
            className="grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <PanelLeft className="size-4" />
          </button>
        )}
        {onClose && (
          <button
            onClick={onClose}
            aria-label="Close menu"
            className="grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      <div className="px-3 pt-2 pb-3">
        <ModeSwitch mode={mode} onChange={onModeChange} />
      </div>

      <div className="scroll-thin relative min-h-0 flex-1 overflow-y-auto px-2">
        <AnimatePresence mode="wait" initial={false}>
          {mode === "default" ? (
            <motion.div
              key="default"
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -6 }}
              transition={{ duration: 0.18 }}
            >
              <button
                onClick={() => {
                  chat.newChat();
                  onClose?.();
                }}
                className="group flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-foreground transition-colors hover:bg-muted"
              >
                <Plus className="size-4 text-muted-foreground transition-transform duration-300 group-hover:rotate-90 group-hover:text-foreground" />
                New chat
              </button>

              <p className="px-2.5 pt-5 pb-1.5 text-xs font-medium text-subtle">Recent</p>
              {chat.sessions.length === 0 ? (
                <p className="px-2.5 py-1 text-xs leading-relaxed text-subtle">Your conversations will show up here.</p>
              ) : (
                <ul className="space-y-0.5">
                  <AnimatePresence initial={false}>
                    {chat.sessions.map((s) => {
                      const active = s.id === chat.activeId;
                      return (
                        <motion.li
                          key={s.id}
                          layout
                          initial={{ opacity: 0, y: -6, filter: "blur(4px)" }}
                          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.3 }}
                          className="group relative"
                        >
                          {active && (
                            <motion.span layoutId="chat-pill" transition={spring} className="absolute inset-0 rounded-lg bg-muted" />
                          )}
                          <button
                            onClick={() => {
                              chat.selectChat(s.id);
                              onClose?.();
                            }}
                            className={cn(
                              "relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition-colors",
                              active ? "text-foreground" : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                            )}
                          >
                            {s.ended ? (
                              <ShieldX className="size-3.5 shrink-0 opacity-60" aria-label={`Ended by ${profile.agent}`} />
                            ) : (
                              <MessageSquare className="size-3.5 shrink-0 opacity-60" />
                            )}
                            <span className="truncate pr-5">{s.title}</span>
                          </button>
                          <button
                            onClick={() => chat.deleteChat(s.id)}
                            aria-label="Delete chat"
                            className="absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded-md text-subtle opacity-0 transition hover:bg-border hover:text-foreground group-hover:opacity-100"
                          >
                            <X className="size-3" />
                          </button>
                        </motion.li>
                      );
                    })}
                  </AnimatePresence>
                </ul>
              )}
            </motion.div>
          ) : (
            <motion.nav
              key="regular"
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -6 }}
              transition={{ duration: 0.18 }}
              aria-label="Sections"
            >
              <p className="px-2.5 pb-1.5 text-xs font-medium text-subtle">On this page</p>
              <ul className="space-y-0.5">
                {sections.map((s) => {
                  const active = s.id === activeSection;
                  return (
                    <li key={s.id} className="relative">
                      {active && (
                        <motion.span layoutId="nav-pill" transition={spring} className="absolute inset-0 rounded-lg bg-muted" />
                      )}
                      <button
                        onClick={() => {
                          onNavigate(s.id);
                          onClose?.();
                        }}
                        className={cn(
                          "relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors",
                          active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <s.icon className="size-4 opacity-70" />
                        {s.label}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </motion.nav>
          )}
        </AnimatePresence>
      </div>

      <div className="space-y-2 border-t border-border px-2 pt-2 pb-3">
        <Link
          href={profile.links.blog}
          className="group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <NotebookPen className="size-4 opacity-70" />
          Blog
          <span className="ml-auto text-subtle transition-transform group-hover:translate-x-0.5" aria-hidden="true">
            →
          </span>
        </Link>
        <Link
          href="/playground"
          className="group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <PlaygroundLogo className="-mx-px size-[18px] opacity-80" />
          Odyssey Playground
          <span className="ml-auto text-subtle transition-transform group-hover:translate-x-0.5" aria-hidden="true">
            →
          </span>
        </Link>
        {/* a full page load, not <Link>: the microphone is only allowed on pages loaded from /pantheon */}
        <a
          href="/pantheon"
          className="group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <PantheonLogo className="size-4 opacity-70" />
          Pantheon Playground
          <span className="ml-auto text-subtle transition-transform group-hover:translate-x-0.5" aria-hidden="true">
            →
          </span>
        </a>
        <Socials />
        <ThemeSwitch className="mx-0.5" />
        <p className="flex items-center gap-1.5 px-2 pt-0.5 text-[11px] text-subtle">
          <Zap className="size-3" /> {profile.agent} runs on Groq and Cloudflare
        </p>
        <p className="flex items-center gap-1.5 px-2 text-[11px] text-subtle">
          <Link href="/privacy" className="transition-colors hover:text-foreground">
            Privacy
          </Link>
          <span aria-hidden="true">·</span>
          <Link href="/terms" className="transition-colors hover:text-foreground">
            Terms
          </Link>
        </p>
      </div>
    </div>
  );
}

/** Icon rail shown when the desktop sidebar is collapsed. */
export function SidebarRail({
  mode,
  onModeChange,
  chat,
  onExpand,
}: {
  mode: Mode;
  onModeChange: (m: Mode) => void;
  chat: ChatStore;
  onExpand: () => void;
}) {
  const btn =
    "relative grid size-9 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";
  return (
    <div className="flex h-full w-16 flex-col items-center gap-1 py-3">
      <button onClick={onExpand} aria-label="Expand sidebar" className={btn}>
        <PanelLeft className="size-4" />
      </button>
      <div className="my-2 h-px w-6 bg-border" />
      {(["default", "regular"] as const).map((m) => (
        <button
          key={m}
          onClick={() => onModeChange(m)}
          aria-label={m === "default" ? "Bloom (chat)" : "Regular (page)"}
          title={m === "default" ? "Bloom" : "Regular"}
          className={cn(btn, mode === m && "text-foreground")}
        >
          {mode === m && <motion.span layoutId="rail-pill" transition={spring} className="absolute inset-0 rounded-lg bg-muted" />}
          {m === "default" ? <Mark className="relative size-4" /> : <LayoutGrid className="relative size-4" />}
        </button>
      ))}
      {mode === "default" && (
        <button onClick={chat.newChat} aria-label="New chat" className={btn}>
          <Plus className="size-4" />
        </button>
      )}
      <div className="flex-1" />
      <Link href={profile.links.blog} aria-label="Blog" title="Blog" className={btn}>
        <NotebookPen className="size-4" />
      </Link>
      <Link href="/playground" aria-label="Odyssey Playground" title="Odyssey Playground" className={btn}>
        <PlaygroundLogo className="size-[18px]" />
      </Link>
      <a href="/pantheon" aria-label="Pantheon Playground" title="Pantheon Playground" className={btn}>
        <PantheonLogo className="size-4" />
      </a>
      <ThemeToggle className="size-9" />
      <img src={profile.avatar} alt="" className="mt-1 size-8 rounded-full object-cover ring-1 ring-border" />
    </div>
  );
}
