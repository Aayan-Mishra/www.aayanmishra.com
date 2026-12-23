"use client";

// Where a message is written: add text files, type, pick the model, or speak. The microphone puts what's said in the
// box to look over first; the blue button sends it as soon as you pause, and becomes Send once there's
// something typed.

import { ArrowUp, AudioLines, ChevronDown, FileText, Mic, Plus, Square, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Menu, MenuItem } from "@/components/playground/ui";
import { LIMITS } from "@/lib/pantheon";
import type { Listed } from "@/lib/server/pantheon";
import { cn } from "@/lib/utils";
import type { TextFile } from "./chats";
import { ModelLogo } from "./model-logo";
import { useCanSpeak, VoiceInput } from "./voice";

/** "Atlas Flash 7B Preview" as "Atlas Flash", where there's little room. */
export const shortName = (name: string) => name.replace(/\s+\d+(?:\.\d+)?B\b.*$/i, "");

const MAX_FILES = 5;
// text of any kind: the models can't read pictures or PDFs
const ACCEPT = ".txt,.md,.csv,.tsv,.json,.jsonl,.yaml,.yml,.toml,.xml,.html,.css,.js,.jsx,.ts,.tsx,.py,.ipynb,.java,.kt,.swift,.c,.h,.cpp,.hpp,.cs,.go,.rs,.rb,.php,.sh,.sql,.r,.tex,.log,text/*";

const round = "grid size-10 shrink-0 place-items-center rounded-full transition-colors";

export type Draft = { text: string; files: TextFile[] };

export function Composer({
  draft,
  onDraft,
  models,
  model,
  onModel,
  busy,
  onSend,
  onStop,
  box,
}: {
  draft: Draft;
  onDraft: (d: Draft) => void;
  models: Listed[];
  model: Listed;
  onModel: (id: string) => void;
  busy: boolean;
  onSend: (d: Draft) => void;
  onStop: () => void;
  box: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [voice, setVoice] = useState<"write" | "send" | null>(null);
  const [note, setNote] = useState("");
  const canSpeak = useCanSpeak();
  const ready = !!(draft.text.trim() || draft.files.length);

  // grows with what's typed
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [draft.text, voice, box]);

  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(""), 6000);
    return () => clearTimeout(t);
  }, [note]);

  const add = async (picked: FileList | null) => {
    // copied first: the browser empties its own list once the picker is cleared, or a drop has ended
    const list = [...(picked ?? [])];
    const files = [...draft.files];
    let room = LIMITS.message - draft.text.length - files.reduce((n, f) => n + f.text.length + f.name.length + 20, 0) - 500;
    let why = "";
    for (const f of list) {
      if (files.length >= MAX_FILES) why = `You can add up to ${MAX_FILES} files.`;
      else if (f.size > LIMITS.message * 4) why = `${f.name} is too long for these models to read.`;
      else {
        const text = await f.text();
        if (text.includes("\u0000") || text.includes("\ufffd")) why = `${f.name} isn't a text file, and these models only read text.`;
        else if (text.length > room) why = `${f.name} is too long to add here.`;
        else {
          files.push({ name: f.name.slice(0, 120), text });
          room -= text.length + f.name.length + 20;
        }
      }
    }
    setNote(why);
    onDraft({ ...draft, files });
    box.current?.focus();
  };

  const send = () => {
    if (ready && !busy) onSend(draft);
  };

  if (voice)
    return (
      <VoiceInput
        stopsItself={voice === "send"}
        onCancel={() => setVoice(null)}
        onDone={(said) => {
          const next = { ...draft, text: [draft.text.trimEnd(), said].filter(Boolean).join(" ").slice(0, LIMITS.message) };
          setVoice(null);
          if (voice === "send") onSend(next);
          else {
            onDraft(next);
            setTimeout(() => box.current?.focus());
          }
        }}
      />
    );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void add(e.dataTransfer.files);
      }}
      className="relative rounded-[28px] border border-border bg-surface p-2 shadow-sm transition-colors focus-within:border-border-strong"
    >
      {draft.files.length > 0 && (
        <div className="flex flex-wrap gap-2 px-1 pt-1 pb-2">
          {draft.files.map((f, i) => (
            <span key={i} className="flex items-center gap-1.5 rounded-xl bg-muted py-1.5 pr-1.5 pl-3 text-xs">
              <FileText className="size-3.5 text-muted-foreground" />
              <span className="max-w-48 truncate">{f.name}</span>
              <button type="button" aria-label={`Take out ${f.name}`} onClick={() => onDraft({ ...draft, files: draft.files.filter((_, j) => j !== i) })} className="rounded-md p-0.5 text-subtle hover:text-foreground">
                <X className="size-3.5" />
              </button>
            </span>
          ))}
        </div>
      )}
      {/* on a phone, what you type has a row to itself */}
      <div className="flex flex-wrap items-end gap-1 sm:flex-nowrap">
        <input
          ref={picker}
          type="file"
          multiple
          accept={ACCEPT}
          hidden
          onChange={(e) => {
            void add(e.target.files);
            e.target.value = "";
          }}
        />
        <button type="button" aria-label="Add text files" title="Add text files" onClick={() => picker.current?.click()} className={cn(round, "bg-muted hover:bg-border")}>
          <Plus className="size-5" />
        </button>
        <textarea
          ref={box}
          rows={1}
          value={draft.text}
          maxLength={LIMITS.message}
          autoFocus
          aria-label={`Message ${model.name}`}
          placeholder={`Ask ${shortName(model.name)} anything…`}
          onChange={(e) => onDraft({ ...draft, text: e.target.value })}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            send();
          }}
          className="scroll-thin order-first min-w-0 flex-[1_0_100%] resize-none bg-transparent px-2 py-2 text-base sm:order-none sm:flex-1 leading-6 outline-none placeholder:text-muted-foreground sm:text-[15px]"
        />
        <Menu
          label={`Model: ${model.name}`}
          // on a phone it opens above the whole box: from the button, it would run off the screen's left edge
          outer="static ml-auto sm:relative sm:ml-0"
          align="right"
          className="h-10 border-0 px-2.5 text-sm whitespace-nowrap text-foreground"
          button={
            <>
              <ModelLogo id={model.id} className="size-[18px]" /> {shortName(model.name)} <ChevronDown className="size-3.5 text-muted-foreground" />
            </>
          }
        >
          {(close) => (
            <div className="w-72">
              {models.map((m) => (
                <MenuItem
                  key={m.id}
                  active={m.id === model.id}
                  icon={<ModelLogo id={m.id} className="size-6 text-foreground" />}
                  title={m.name}
                  note={m.stage === "starting" ? "Starting up. This can take about 5 minutes." : m.stage === "off" ? "Not running right now." : m.about}
                  onClick={() => {
                    onModel(m.id);
                    close();
                  }}
                />
              ))}
            </div>
          )}
        </Menu>
        {canSpeak && !busy && (
          <button type="button" aria-label="Speak, then look it over" title="Speak, then look it over" onClick={() => setVoice("write")} className={cn(round, "text-muted-foreground hover:bg-muted hover:text-foreground")}>
            <Mic className="size-5" />
          </button>
        )}
        {busy ? (
          <button type="button" aria-label="Stop" title="Stop" onClick={onStop} className={cn(round, "bg-foreground text-background hover:opacity-90")}>
            <Square className="size-3.5 fill-current" />
          </button>
        ) : ready || !canSpeak ? (
          <button type="submit" aria-label="Send" title="Send" disabled={!ready} className={cn(round, "bg-foreground text-background hover:opacity-90 disabled:opacity-30")}>
            <ArrowUp className="size-5" />
          </button>
        ) : (
          <button type="button" aria-label="Speak and send" title="Speak, and it sends when you pause" onClick={() => setVoice("send")} className={cn(round, "bg-muted text-blue-600 hover:bg-border dark:text-blue-400")}>
            <AudioLines className="size-5" />
          </button>
        )}
      </div>
      {note && (
        <p role="alert" className="px-3 pt-2 pb-1 text-xs text-red-700 dark:text-red-300">
          {note}
        </p>
      )}
    </form>
  );
}
