"use client";

// The prompt bar that floats at the bottom of every Playground page. Sending makes it with Odyssey Pro
// (components/playground/making.ts) and takes you to Create to watch.

import { ArrowUp, Clock, ImageIcon, RectangleHorizontal, RectangleVertical, Shapes, Square, Video, Wand } from "lucide-react";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { Menu, MenuItem, chip } from "./ui";

export type Kind = "auto" | "image" | "video";
export type Aspect = "auto" | "landscape" | "square" | "portrait";
export type Settings = { prompt: string; kind: Kind; aspect: Aspect };

const KINDS: Record<Kind, { title: string; note: string; Icon: typeof Wand }> = {
  auto: { title: "Auto", note: "Odyssey Pro picks an image or a video", Icon: Wand },
  image: { title: "Image", note: "A still picture", Icon: ImageIcon },
  video: { title: "Video", note: "5 seconds, with its own sound", Icon: Video },
};

const ASPECTS: Record<Aspect, { title: string; Icon: typeof Square }> = {
  auto: { title: "Auto", Icon: Shapes },
  landscape: { title: "Landscape", Icon: RectangleHorizontal },
  square: { title: "Square", Icon: Square },
  portrait: { title: "Portrait", Icon: RectangleVertical },
};

/** `closed` says why nothing can be made right now, if that's so; `cost` is about how much of today's
 *  shared GPU time this would use, when that can be read. */
export function Composer({
  s,
  set,
  onSend,
  closed,
  cost,
  id = "playground-prompt",
}: {
  s: Settings;
  set: (patch: Partial<Settings>) => void;
  onSend: () => void;
  closed?: string;
  cost?: string;
  id?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // grow with the text, up to about six lines
  useEffect(() => {
    const t = ref.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${Math.min(t.scrollHeight, 160)}px`;
  }, [s.prompt]);
  const K = KINDS[s.kind];
  const A = ASPECTS[s.aspect];
  const ready = !!s.prompt.trim() && !closed;
  const send = () => {
    if (ready) onSend();
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
      className="pointer-events-auto mx-auto w-full max-w-3xl rounded-3xl border border-border bg-background/85 p-2.5 shadow-[0_12px_48px_-12px_rgba(0,0,0,0.45)] backdrop-blur-xl"
    >
      {closed && <p className="px-3 pt-1 pb-1.5 text-xs text-amber-700 dark:text-amber-300">{closed}</p>}
      <div className="flex items-end gap-2">
        <label htmlFor={id} className="sr-only">
          Describe an image or video
        </label>
        <textarea
          ref={ref}
          id={id}
          rows={1}
          value={s.prompt}
          onChange={(e) => set({ prompt: e.target.value })}
          onKeyDown={(e) => {
            // Enter sends, Shift+Enter starts a new line
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          maxLength={500}
          placeholder="Describe an image or video…"
          className="max-h-40 min-h-10 flex-1 resize-none bg-transparent px-3 py-2.5 text-[15px] leading-5 outline-none placeholder:text-subtle"
        />
        <button
          type="submit"
          disabled={!ready}
          aria-label="Make it"
          title={closed ?? "Make it"}
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition-opacity disabled:opacity-25"
        >
          <ArrowUp className="size-4" />
        </button>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 px-0.5">
        <Menu
          label="Image or video"
          button={
            <>
              <K.Icon className="size-3.5" /> {K.title}
            </>
          }
        >
          {(close) =>
            (Object.keys(KINDS) as Kind[]).map((k) => {
              const { title, note, Icon } = KINDS[k];
              return (
                <MenuItem
                  key={k}
                  active={s.kind === k}
                  icon={<Icon className="size-4" />}
                  title={title}
                  note={note}
                  onClick={() => {
                    set({ kind: k });
                    close();
                  }}
                />
              );
            })
          }
        </Menu>
        <Menu
          label="Shape"
          button={
            <>
              <A.Icon className="size-3.5" /> {A.title}
            </>
          }
        >
          {(close) =>
            (Object.keys(ASPECTS) as Aspect[]).map((a) => {
              const { title, Icon } = ASPECTS[a];
              return (
                <MenuItem
                  key={a}
                  active={s.aspect === a}
                  icon={<Icon className="size-4" />}
                  title={title}
                  note={a === "auto" ? "Odyssey Pro picks the shape" : undefined}
                  onClick={() => {
                    set({ aspect: a });
                    close();
                  }}
                />
              );
            })
          }
        </Menu>
        {s.kind === "video" && (
          <span className={cn(chip, "hover:bg-transparent hover:text-muted-foreground")} title="Videos are 5 seconds, with their own sound">
            5 s · with sound
          </span>
        )}
        {cost && (
          <span
            className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-full bg-amber-500/10 px-3 font-mono text-[11px] text-amber-700 dark:text-amber-300"
            title="Everyone shares the day's GPU time"
          >
            <Clock className="size-3" /> {cost}
            <span className="hidden sm:inline">of GPU</span>
          </span>
        )}
      </div>
    </form>
  );
}
