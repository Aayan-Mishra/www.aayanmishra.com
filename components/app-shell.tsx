"use client";

import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { Menu } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useChat } from "@/lib/use-chat";
import type { SectionId } from "@/lib/sections";
import { profile } from "@/lib/portfolio";
import { ChatView } from "./chat/chat-view";
import { ProjectModalProvider } from "./project-modal";
import { ClassicView } from "./classic/classic-view";
import { SidebarPanel, SidebarRail, type Mode, ModeSwitch } from "./sidebar";
import { ThemeToggle, ease } from "./ui/primitives";

/** `initialProject` opens that project's popup on arrival (from /projects/[slug]). */
export function AppShell({ initialProject }: { initialProject?: string } = {}) {
  const chat = useChat();
  // Visitors land on the Regular page; Bloom is a click away (and opens itself when they ask it something)
  const [mode, setMode] = useState<Mode>("regular");
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<SectionId>("about");

  const navigate = useCallback((id: SectionId) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  // From Regular mode: jump into Default (chat) mode with a question already asked.
  const askAI = useCallback(
    (prompt: string) => {
      chat.stop();
      setMode("default");
      chat.send(prompt, { newSession: true });
    },
    [chat],
  );

  // ⌘/Ctrl + B toggles the sidebar, like most editors
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setCollapsed((c) => !c);
      }
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // From a project's popup: ask in the chat that's open, or jump into it from Regular mode.
  const askAboutProject = useCallback(
    (prompt: string) => {
      if (mode !== "default") return askAI(prompt);
      chat.stop();
      chat.send(prompt);
    },
    [mode, askAI, chat],
  );

  const panelProps = {
    mode,
    onModeChange: setMode,
    chat,
    activeSection,
    onNavigate: navigate,
  };

  return (
    <ProjectModalProvider onAsk={askAboutProject} initialSlug={initialProject}>
    <div className="flex h-dvh overflow-hidden bg-background">
      {/* Desktop sidebar */}
      <motion.aside
        initial={false}
        animate={{ width: collapsed ? 64 : 272 }}
        transition={{ type: "spring", bounce: 0, duration: 0.45 }}
        className="relative hidden shrink-0 overflow-hidden border-r border-border md:block"
      >
        <AnimatePresence initial={false} mode="popLayout">
          {collapsed ? (
            <motion.div
              key="rail"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { delay: 0.12 } }}
              exit={{ opacity: 0, transition: { duration: 0.1 } }}
              className="absolute inset-y-0 left-0"
            >
              <SidebarRail mode={mode} onModeChange={setMode} chat={chat} onExpand={() => setCollapsed(false)} />
            </motion.div>
          ) : (
            <motion.div
              key="panel"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1, transition: { delay: 0.12 } }}
              exit={{ opacity: 0, transition: { duration: 0.1 } }}
              className="absolute inset-y-0 left-0 w-[272px]"
            >
              <LayoutGroup id="desktop">
                <SidebarPanel {...panelProps} onCollapse={() => setCollapsed(true)} />
              </LayoutGroup>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.aside>

      {/* Mobile drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 md:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileOpen(false)}
              className="absolute inset-0 bg-black/30 backdrop-blur-[2px]"
            />
            <motion.aside
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", bounce: 0, duration: 0.4 }}
              className="absolute inset-y-0 left-0 w-[84%] max-w-[300px] border-r border-border bg-background shadow-2xl"
            >
              <LayoutGroup id="drawer">
                <SidebarPanel {...panelProps} onClose={() => setMobileOpen(false)} />
              </LayoutGroup>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      <main className="relative flex min-w-0 flex-1 flex-col">
        {/* Mobile top bar */}
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3 md:hidden">
          <button
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
            className="grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <Menu className="size-[18px]" />
          </button>
          <img src={profile.avatar} alt="" className="size-7 rounded-full object-cover ring-1 ring-border" />
          <span className="hidden text-sm font-medium min-[400px]:inline">{profile.firstName}</span>
          <ThemeToggle className="ml-auto size-9" />
          <div className="w-[164px]">
            <LayoutGroup id="header">
              <ModeSwitch mode={mode} onChange={setMode} />
            </LayoutGroup>
          </div>
        </header>

        <div className="relative min-h-0 flex-1">
          {/* Desktop theme toggle, always in reach */}
          <div className="absolute top-3 right-3 z-30 hidden rounded-xl border border-border bg-surface/80 p-0.5 shadow-sm backdrop-blur md:block">
            <ThemeToggle />
          </div>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={mode}
              initial={{ opacity: 0, filter: "blur(8px)", scale: 0.99 }}
              animate={{ opacity: 1, filter: "blur(0px)", scale: 1 }}
              exit={{ opacity: 0, filter: "blur(8px)", scale: 0.99 }}
              transition={{ duration: 0.3, ease }}
              className="absolute inset-0"
            >
              {mode === "default" ? (
                <ChatView chat={chat} />
              ) : (
                <ClassicView onSectionChange={setActiveSection} onAskAI={askAI} />
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>
    </div>
    </ProjectModalProvider>
  );
}
