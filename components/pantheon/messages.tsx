"use client";

// The conversation: what was asked, each reply with its thinking tucked away above it, and the orb that shows
// what the model is doing while it works.

import { Check, ChevronRight, Copy, FileText, RotateCcw } from "lucide-react";
import { memo, useEffect, useState } from "react";
import { ThinkingOrbs, type ThinkingOrbsState } from "@/components/ui/thinking-orbs";
import type { ToolUse } from "@/lib/pantheon";
import { cn } from "@/lib/utils";
import type { Answered, Asked, Message } from "./chats";
import { Markdown } from "./markdown";
import { ModelLogo } from "./model-logo";
import type { Live, Stage } from "./use-reply";

const seconds = (s: number) => (s < 1.5 ? "a second" : s < 90 ? `${Math.round(s)} seconds` : `${Math.round(s / 60)} minutes`);

const ORB: Record<Stage, ThinkingOrbsState> = { waking: "idle", waiting: "waiting", thinking: "thinking", solving: "solving", writing: "writing" };

function label(live: Live, name: string, waited: number) {
  if (live.stage === "waking") return `${name} is waking up. This can take about 5 minutes…`;
  if (live.stage === "waiting") return waited > 12 ? "Still waiting for a GPU…" : `Getting ${name} ready…`;
  return live.stage === "thinking" ? "Thinking…" : live.stage === "solving" ? "Calculating…" : "Writing…";
}

const action = "flex size-8 items-center justify-center rounded-lg text-subtle transition-colors hover:bg-muted hover:text-foreground";

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <button type="button" aria-label={copied ? "Copied" : "Copy"} title="Copy" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})} className={action}>
      {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
    </button>
  );
}

function Thinking({ text, title, open: openAtFirst = false, streaming }: { text: string; title: string; open?: boolean; streaming?: boolean }) {
  const [open, setOpen] = useState(openAtFirst);
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground">
        {title} <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90")} />
      </button>
      {open && <Markdown text={text} streaming={streaming} className="mt-2 border-l-2 border-border pl-4 text-sm leading-6 text-muted-foreground [&_strong]:text-muted-foreground" />}
    </div>
  );
}

const grouped = (n: string) => n.replace(/^-?\d{4,}(?=\.|$)/, (d) => d.replace(/\B(?=(\d{3})+$)/g, ","));

/** The sums a model gave its calculator, tucked away above its reply. */
function Sums({ tools }: { tools: ToolUse[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground">
        Used the calculator{tools.length > 1 && ` ${tools.length} times`} <ChevronRight className={cn("size-3.5 transition-transform", open && "rotate-90")} />
      </button>
      {open && (
        <ul className="mt-2 space-y-1.5 border-l-2 border-border pl-4 font-mono text-[13px] leading-6 break-words text-muted-foreground">
          {tools.map((t, i) => {
            const [value, note] = t.output.split(" (rounded");
            const sum = /^-?[\d.e-]+$/.test(value);
            return (
              <li key={i}>
                {t.input.replaceAll("**", "^").replaceAll("*", "×")} {t.ok ? <span className="text-foreground">{sum ? `${note === undefined ? "=" : "≈"} ${grouped(value)}` : `→ ${t.output}`}</span> : <span className="font-sans text-subtle">(couldn&rsquo;t be worked out)</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

const Question = memo(function Question({ m }: { m: Asked }) {
  return (
    <div className="flex flex-col items-end gap-2">
      {!!m.files?.length && (
        <div className="flex max-w-[85%] flex-wrap justify-end gap-2">
          {m.files.map((f, i) => (
            <span key={i} className="flex items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 text-xs text-muted-foreground">
              <FileText className="size-3.5" /> {f.name}
            </span>
          ))}
        </div>
      )}
      {m.text && <p className="max-w-[85%] rounded-3xl bg-muted px-4 py-2.5 text-[15px] leading-7 break-words whitespace-pre-wrap">{m.text}</p>}
    </div>
  );
});

/** What to say under a reply that didn't end by itself. */
const ENDED: Partial<Record<NonNullable<Answered["finish"]>, string>> = {
  length: "It reached the longest reply it's set to write.",
  time: "It ran out of time for one reply.",
  stopped: "You stopped this reply.",
};

const Answer = memo(function Answer({ m, name, latest, onAgain, onMore }: { m: Answered; name: string; latest: boolean; onAgain: () => void; onMore: () => void }) {
  const speed = m.tokens && m.seconds && m.seconds > 0.5 ? Math.round(m.tokens / m.seconds) : 0;
  const cut = !!m.text && (m.finish === "length" || m.finish === "time");
  return (
    <div className="group space-y-3">
      {m.reasoning && <Thinking text={m.reasoning} title={m.thought ? `Thought for ${seconds(m.thought)}` : "Thoughts"} open={!m.text && !m.error} />}
      {!!m.tools?.length && <Sums tools={m.tools} />}
      {m.text && <Markdown text={m.text} />}
      {m.error && (
        <ThinkingOrbs state="error" size={28} role="alert" className="w-full">
          <span className="text-sm text-muted-foreground">{m.error.message}</span>
        </ThinkingOrbs>
      )}
      {m.finish === "stop" && !m.text && <p className="text-sm text-subtle">It stopped without an answer. Try again.</p>}
      {m.finish && ENDED[m.finish] && <p className="text-sm text-subtle">{!m.text && m.finish !== "stopped" ? "It ran out of room while it was still thinking. Try again, or ask for less at once." : ENDED[m.finish]}</p>}
      <div className={cn("-ml-2 flex items-center gap-0.5", !latest && "transition-opacity focus-within:opacity-100 sm:opacity-0 sm:group-hover:opacity-100")}>
        {m.text && <CopyButton text={m.text} />}
        {latest && (
          <button type="button" aria-label="Try again" title="Try again" onClick={onAgain} className={action}>
            <RotateCcw className="size-4" />
          </button>
        )}
        {latest && cut && (
          <button type="button" onClick={onMore} className="ml-1 rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
            Keep going
          </button>
        )}
        <span className="ml-2 flex items-center gap-1.5 text-xs text-subtle">
          <ModelLogo id={m.model} className="size-4" />
          <span>
            {name}
            {speed > 0 && ` · ${speed} tokens a second`}
          </span>
        </span>
      </div>
    </div>
  );
});

/** The reply being written. The orb changes shape with what the model is doing. */
function Writing({ live, name }: { live: Live; name: string }) {
  const [waited, setWaited] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setWaited((Date.now() - live.began) / 1000), 1000);
    return () => clearInterval(t);
  }, [live.began]);
  return (
    <div className="space-y-3">
      {live.reasoning && <Thinking text={live.reasoning} title={live.thought ? `Thought for ${seconds(live.thought)}` : "Show its thinking"} streaming={live.stage === "thinking"} />}
      {!!live.tools.length && <Sums tools={live.tools} />}
      {live.text && <Markdown text={live.text} streaming />}
      <ThinkingOrbs state={ORB[live.stage]} tone="current" size={live.text ? 40 : 64} interactive={false}>
        <ThinkingOrbs.Label>{label(live, name, waited)}</ThinkingOrbs.Label>
      </ThinkingOrbs>
    </div>
  );
}

export function Messages({ messages, live, nameOf, onAgain, onMore }: { messages: Message[]; live: Live | null; nameOf: (model: string) => string; onAgain: () => void; onMore: () => void }) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 pt-6 pb-10 sm:px-6">
      {messages.map((m, i) =>
        m.role === "user" ? <Question key={m.id} m={m} /> : <Answer key={m.id} m={m} name={nameOf(m.model)} latest={!live && i === messages.length - 1} onAgain={onAgain} onMore={onMore} />,
      )}
      {live && <Writing live={live} name={nameOf(live.model)} />}
    </div>
  );
}
