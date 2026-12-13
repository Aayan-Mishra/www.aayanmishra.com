"use client";

import { AnimatePresence, motion } from "motion/react";
import { Check, CircleAlert, Copy, CornerDownRight, RefreshCw, ThumbsDown, ThumbsUp, Timer } from "lucide-react";
import { useState } from "react";
import type { AssistantMessage, UserMessage } from "@/lib/use-chat";
import { cn } from "@/lib/utils";
import { MarkAvatar, type MarkState } from "../ui/mark";
import { ease } from "../ui/primitives";
import { Markdown } from "./markdown";
import { ImageCard } from "./image-card";
import { ProteinCard } from "./protein-card";
import { ToolSteps } from "./tool-steps";
import { Widget } from "./widgets";

export function UserBubble({ m }: { m: UserMessage }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12, scale: 0.97, filter: "blur(4px)" }}
      animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
      transition={{ duration: 0.4, ease }}
      style={{ transformOrigin: "100% 100%" }}
      className="flex flex-col items-end gap-1.5"
    >
      {m.image && (
        <img
          src={m.image}
          alt="Photo sent for Stallion"
          className={cn("max-h-52 max-w-[60%] rounded-[20px] object-cover ring-1 ring-border", !m.text && "rounded-br-md")}
        />
      )}
      {m.text && (
        <div className="max-w-[85%] rounded-[20px] rounded-br-md bg-muted px-4 py-2.5 text-[15px] leading-6 whitespace-pre-wrap text-foreground">
          {m.text}
        </div>
      )}
    </motion.div>
  );
}

function IconButton({
  label,
  onClick,
  active,
  children,
}: {
  label: string;
  onClick?: () => void;
  active?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "grid size-7 place-items-center rounded-md transition-colors hover:bg-muted hover:text-foreground",
        active ? "text-foreground" : "text-subtle",
      )}
    >
      {children}
    </button>
  );
}

const formatMs = (ms: number) => {
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}m ${s % 60}s`;
};

/** "Generated in 3.2s · first word 1.1s" (or "Saved answer, shown in 0.4s"): fades in while the
 *  pointer is on the actions row. */
function GenerationStat({ m }: { m: AssistantMessage }) {
  if (!m.finishedAt || m.egg) return null; // no timings under the hidden reply
  const total = m.finishedAt - m.startedAt;
  const first = m.firstTokenAt ? m.firstTokenAt - m.startedAt : null;
  return (
    <span
      className={cn(
        "ml-2 inline-flex min-w-0 items-center gap-1.5 truncate text-xs text-subtle tabular-nums",
        "-translate-x-1 opacity-0 blur-[2px] transition-[opacity,translate,filter] duration-300 ease-out",
        "group-hover/actions:translate-x-0 group-hover/actions:opacity-100 group-hover/actions:blur-[0px]",
        "group-focus-within/actions:translate-x-0 group-focus-within/actions:opacity-100 group-focus-within/actions:blur-[0px]",
        // touch screens have no hover, so keep it visible there
        "[@media(hover:none)]:translate-x-0 [@media(hover:none)]:opacity-100 [@media(hover:none)]:blur-[0px]",
      )}
    >
      <Timer className="size-3.5 shrink-0" />
      <span>
        {m.stopped ? "Stopped after" : m.saved ? "Saved answer, shown in" : "Generated in"}{" "}
        <span className="text-muted-foreground">{formatMs(total)}</span>
      </span>
      {first !== null && !m.saved && <span className="hidden sm:inline">· first word {formatMs(first)}</span>}
    </span>
  );
}

function Actions({ m, onRegenerate }: { m: AssistantMessage; onRegenerate?: () => void }) {
  const text = m.text;
  const [copied, setCopied] = useState(false);
  const [vote, setVote] = useState<"up" | "down" | null>(null);
  return (
    <motion.div
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: 0.1 }}
      // full width so hovering anywhere near the buttons reveals the stat
      className="group/actions -ml-1.5 flex w-full items-center gap-0.5 py-0.5"
    >
      <IconButton
        label={copied ? "Copied" : "Copy"}
        onClick={() => {
          navigator.clipboard?.writeText(text.replace(/\*\*/g, ""));
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={copied ? "y" : "n"}
            initial={{ scale: 0.5, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.5, opacity: 0 }}
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          </motion.span>
        </AnimatePresence>
      </IconButton>
      {onRegenerate && (
        <IconButton label="Regenerate" onClick={onRegenerate}>
          <RefreshCw className="size-3.5" />
        </IconButton>
      )}
      <IconButton label="Good response" active={vote === "up"} onClick={() => setVote(vote === "up" ? null : "up")}>
        <ThumbsUp className={cn("size-3.5", vote === "up" && "fill-current")} />
      </IconButton>
      <IconButton label="Bad response" active={vote === "down"} onClick={() => setVote(vote === "down" ? null : "down")}>
        <ThumbsDown className={cn("size-3.5", vote === "down" && "fill-current")} />
      </IconButton>
      <GenerationStat m={m} />
    </motion.div>
  );
}

export function AssistantTurn({
  m,
  isLast,
  onRegenerate,
  onFollowUp,
}: {
  m: AssistantMessage;
  isLast: boolean;
  /** omitted in an ended chat */
  onRegenerate?: () => void;
  onFollowUp: (q: string) => void;
}) {
  const powering = m.egg && m.phase === "thinking";
  // drawing an image: Bloom holds its pen
  const drawing = m.steps.some((s) => s.name === "generate_image" && s.status === "running");
  // folding a protein: glasses on, reading the sequence
  const folding = m.steps.some((s) => s.name === "fold_protein" && s.status === "running");
  const markState: MarkState = powering
    ? "powering"
    : m.phase === "thinking"
      ? "thinking"
      : m.phase === "tools"
        ? drawing
          ? "writing"
          : folding
            ? "thinking"
            : "searching"
        : m.phase === "streaming"
          ? "writing"
          : m.stopped || m.error
            ? "stopped"
            : "idle";
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: 0.08, ease }}
      className="flex gap-3.5"
    >
      <MarkAvatar
        state={markState}
        follow={isLast}
        className={cn(
          "mt-0.5 transition-[color,filter] duration-700",
          powering && "text-[#E3A83A] drop-shadow-[0_0_6px_rgba(227,168,58,0.65)]",
        )}
      />
      <div className="min-w-0 flex-1 space-y-3">
        <ToolSteps steps={m.steps} phase={m.phase} status={m.status} mono={m.egg} />

        {m.steps
          .filter((s) => s.name === "generate_image")
          .map((s) => (
            <ImageCard key={s.id} step={s} />
          ))}

        {m.steps
          .filter((s) => s.name === "fold_protein")
          .map((s) => (
            <ProteinCard key={s.id} step={s} />
          ))}

        {m.text && <Markdown text={m.text} streaming={m.phase === "streaming"} />}

        {m.showWidget && m.widget && (
          <motion.div
            initial={{ opacity: 0, y: 10, filter: "blur(6px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            transition={{ duration: 0.5, ease }}
            className="pt-1"
          >
            <Widget spec={m.widget} />
          </motion.div>
        )}

        {m.error && (
          <motion.p
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease }}
            role="alert"
            className="flex items-start gap-2 text-sm leading-6 text-muted-foreground"
          >
            <CircleAlert className="mt-1 size-4 shrink-0 text-subtle" />
            {m.error}
          </motion.p>
        )}

        {m.stopped && (
          <p className="text-xs text-subtle italic">Response stopped.</p>
        )}

        {m.phase === "done" && <Actions m={m} onRegenerate={onRegenerate} />}

        {isLast && m.phase === "done" && m.followUps.length > 0 && (
          <div className="flex flex-col items-start gap-1.5 pt-1">
            {m.followUps.map((f, i) => (
              <motion.button
                key={f}
                initial={{ opacity: 0, x: -6, filter: "blur(4px)" }}
                animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
                transition={{ duration: 0.4, delay: 0.2 + i * 0.07, ease }}
                onClick={() => onFollowUp(f)}
                className="group inline-flex items-center gap-2 rounded-full border border-border px-3 py-1.5 text-[13px] text-muted-foreground transition-colors hover:border-border-strong hover:bg-muted/60 hover:text-foreground"
              >
                <CornerDownRight className="size-3.5 text-subtle transition-colors group-hover:text-foreground" />
                {f}
              </motion.button>
            ))}
          </div>
        )}
      </div>
    </motion.div>
  );
}
