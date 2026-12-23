"use client";

// The left side: a new chat, the way to Odyssey Playground, your chats, what's left of today, and your account.

import { ArrowLeft, Grid2x2Plus, LogOut, MessageCircle, Moon, PanelLeft, Plus, Search, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { signOut } from "@/app/playground/actions";
import { PlaygroundLogo } from "@/components/playground/logo";
import { ProfileIcon } from "@/components/playground/profile-icon";
import { Menu, MenuItem } from "@/components/playground/ui";
import { setTheme, useTheme } from "@/lib/theme";
import type { Today } from "@/lib/server/pantheon";
import type { Viewer } from "@/lib/server/playground-access";
import { cn } from "@/lib/utils";
import type { Chat } from "./chats";
import { PantheonLogo } from "./logo";

const SHOWN = 8;

export const iconButton = "grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";
const row = "flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition-colors";
const heading = "px-3 pb-1 text-xs text-subtle";

export function Sidebar({
  viewer,
  chats,
  open,
  onOpen,
  onNew,
  onRemove,
  onClear,
  today,
  onHide,
}: {
  viewer: Viewer;
  chats: Chat[];
  /** the chat that's open */
  open: string | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  onRemove: (id: string) => void;
  onClear: () => void;
  today: Today;
  onHide: () => void;
}) {
  const [searching, setSearching] = useState(false);
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const { dark } = useTheme();
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (searching) search.current?.focus();
  }, [searching]);

  const wanted = q.trim().toLowerCase();
  const found = wanted ? chats.filter((c) => c.title.toLowerCase().includes(wanted) || c.messages.some((m) => m.text.toLowerCase().includes(wanted))) : chats;
  const shown = all || wanted ? found : found.slice(0, SHOWN);
  const used = today.messages ? { left: today.messages.of - today.messages.used, of: today.messages.of, what: "messages left today" } : today.gpu ? { left: today.gpu.left, of: today.gpu.of, what: "GPU minutes left today" } : null;

  return (
    <div className="flex h-full w-72 flex-col bg-background">
      <div className="flex h-14 shrink-0 items-center gap-1 px-2.5">
        <button type="button" aria-label="Hide the sidebar" title="Hide the sidebar" onClick={onHide} className={iconButton}>
          <PanelLeft className="size-[18px]" />
        </button>
        <button
          type="button"
          aria-label="Search your chats"
          title="Search your chats"
          aria-pressed={searching}
          onClick={() => {
            setSearching((s) => !s);
            setQ("");
          }}
          className={cn(iconButton, searching && "bg-muted text-foreground")}
        >
          <Search className="size-[18px]" />
        </button>
        <span className="ml-auto flex items-center gap-1.5 pr-2 text-sm">
          <PantheonLogo className="size-[18px]" />
          <span>
            <span className="font-semibold">Pantheon</span> <span className="text-muted-foreground">Playground</span>
          </span>
        </span>
      </div>

      <div className="shrink-0 px-2.5 pt-1">
        <button type="button" onClick={onNew} className="flex w-full items-center gap-2.5 rounded-2xl border border-border bg-surface px-3 py-3 text-sm transition-colors hover:bg-muted">
          <span className="grid size-5 place-items-center rounded-full bg-blue-600 text-white dark:bg-blue-500">
            <Plus className="size-3.5" strokeWidth={2.75} />
          </span>
          New chat
        </button>
        {searching && (
          <input
            ref={search}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && (setSearching(false), setQ(""))}
            placeholder="Search your chats"
            aria-label="Search your chats"
            className="mt-2 h-10 w-full rounded-xl border border-border bg-transparent px-3 text-sm outline-none placeholder:text-subtle focus:border-border-strong"
          />
        )}
      </div>

      <nav aria-label="Pantheon Playground" className="scroll-thin min-h-0 flex-1 space-y-6 overflow-y-auto px-2.5 py-5">
        {!wanted && (
          <div>
            {/* not a <Link>: this page may use the microphone, and that mustn't carry over (next.config.ts) */}
            <a href="/playground" className={cn(row, "text-muted-foreground hover:bg-muted/60 hover:text-foreground")}>
              <PlaygroundLogo className="size-[18px]" /> Odyssey Playground
            </a>
          </div>
        )}
        <section aria-label="Chats">
          <h2 className={heading}>{wanted ? "Found" : "Chats"}</h2>
          {shown.length === 0 && <p className="px-3 py-1.5 text-sm text-subtle">{wanted ? "No chats with that in them." : "Your chats will be here. They stay in this browser."}</p>}
          {shown.map((c) => (
            <div key={c.id} className={cn("group flex items-center rounded-xl transition-colors", c.id === open ? "bg-muted" : "hover:bg-muted/60")}>
              <button type="button" aria-current={c.id === open ? "page" : undefined} onClick={() => onOpen(c.id)} className={cn("min-w-0 flex-1 truncate py-2 pl-3 text-left text-sm", c.id === open ? "text-foreground" : "text-muted-foreground group-hover:text-foreground")}>
                {c.title}
              </button>
              {/* the first press asks, the second deletes */}
              <button
                type="button"
                aria-label={removing === c.id ? `Really delete “${c.title}”?` : `Delete “${c.title}”`}
                title="Delete"
                onClick={() => {
                  setRemoving(removing === c.id ? null : c.id);
                  if (removing === c.id) onRemove(c.id);
                }}
                onBlur={() => setRemoving(null)}
                className={cn(
                  "mx-1 grid h-7 min-w-7 shrink-0 place-items-center rounded-lg text-xs transition-opacity",
                  removing === c.id ? "px-2 text-red-700 dark:text-red-300" : "text-subtle hover:text-foreground focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100",
                )}
              >
                {removing === c.id ? "Delete?" : <Trash2 className="size-3.5" />}
              </button>
            </div>
          ))}
          {!wanted && found.length > SHOWN && (
            <button type="button" onClick={() => setAll((a) => !a)} className="px-3 py-2 text-sm text-subtle transition-colors hover:text-foreground">
              {all ? "Show fewer" : "Show more"}
            </button>
          )}
        </section>
      </nav>

      <div className="shrink-0 space-y-1.5 p-2.5">
        {used && (
          <div className="flex items-center gap-2.5 rounded-full border border-border px-4 py-2.5 text-sm">
            <MessageCircle className="size-4 text-blue-600 dark:text-blue-400" />
            <span className="tabular-nums">
              {used.left}
              {used.of !== null && <span className="text-subtle"> of {used.of}</span>} <span className="text-muted-foreground">{used.what}</span>
            </span>
          </div>
        )}
        <div className="flex items-center gap-2.5 py-1 pl-2">
          <ProfileIcon icon={viewer.icon} className="size-8" />
          <span className="min-w-0 flex-1 truncate text-sm">{viewer.name}</span>
          <Menu label="More" align="right" className="flex size-10 justify-center rounded-full border-border p-0" button={<Grid2x2Plus className="size-[18px]" />}>
            {(close) => (
              <>
                <MenuItem title={dark ? "Light mode" : "Dark mode"} icon={<Moon className="size-4" />} onClick={() => (setTheme(dark ? "light" : "dark"), close())} />
                {chats.length > 0 && (
                  <MenuItem
                    title={clearing ? "Really delete them all?" : "Delete all chats"}
                    note={clearing ? "This can't be undone." : undefined}
                    icon={<Trash2 className="size-4" />}
                    onClick={() => {
                      if (!clearing) return setClearing(true);
                      onClear();
                      setClearing(false);
                      close();
                    }}
                  />
                )}
                <a href="/" className="flex w-full items-start gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition-colors hover:bg-muted/60">
                  <ArrowLeft className="mt-0.5 size-4 text-muted-foreground" /> Back to the site
                </a>
                <form action={signOut}>
                  <MenuItem submit title="Sign out" icon={<LogOut className="size-4" />} />
                </form>
              </>
            )}
          </Menu>
        </div>
      </div>
    </div>
  );
}
