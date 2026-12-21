"use client";

// The prompt bar that floats at the bottom of every Playground page. Sending makes it with Odyssey Pro
// (components/playground/making.ts) and takes you to Create to watch.

import { ArrowUp, Check, Clock, Folder, FolderPlus, ImageIcon, ImageUpscale, RectangleHorizontal, RectangleVertical, Shapes, Square, Video, Wand, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { PICTURE_MP, PICTURE_PIXELS, type Megapixels } from "@/lib/picture-size";
import { MAX_PROMPT, type Project } from "@/lib/playground-projects";
import type { LibraryItem } from "@/lib/server/library";
import { cn } from "@/lib/utils";
import { Ruler } from "../ui/ruler";
import { Menu, MenuItem, chip } from "./ui";

export type Kind = "auto" | "image" | "video";
export type Aspect = "auto" | "landscape" | "square" | "portrait";
/** `megapixels` is a picture's size; a video keeps its own. `project` is the id of the one it's made in, and
 *  `picture` one of your pictures, for a video to start from. */
export type Settings = { prompt: string; kind: Kind; aspect: Aspect; megapixels: Megapixels; project: string | null; picture: LibraryItem | null };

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
  projects,
  onNewProject,
  id = "playground-prompt",
}: {
  s: Settings;
  set: (patch: Partial<Settings>) => void;
  onSend: () => void;
  closed?: string;
  cost?: string;
  /** your projects, to make it in one; missing while there are none to offer (they aren't set up) */
  projects?: Project[];
  onNewProject?: () => void;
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
  const over = s.prompt.trim().length - MAX_PROMPT;
  const ready = !!s.prompt.trim() && over <= 0 && !closed;
  const project = projects?.find((p) => p.id === s.project);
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
      {over > 0 && (
        <p role="status" className="px-3 pt-1 pb-1.5 text-xs text-amber-700 dark:text-amber-300">
          {over === 1 ? "1 character" : `${over.toLocaleString("en-AU")} characters`} too long. Keep it under {MAX_PROMPT.toLocaleString("en-AU")}.
        </p>
      )}
      {s.picture && (
        <div className="mb-1.5 flex items-center gap-2.5 rounded-2xl bg-muted p-1.5 pr-2">
          <img src={s.picture.src} alt="" className="size-10 shrink-0 rounded-xl object-cover" />
          <p className="min-w-0 flex-1 text-xs">
            <span className="block font-medium">Video from this picture</span>
            <span className="block truncate text-muted-foreground">It opens on it, in the same shape. Say what happens next.</span>
          </p>
          <button
            type="button"
            aria-label="Don't start from this picture"
            title="Don't start from this picture"
            onClick={() => set({ picture: null })}
            className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>
      )}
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
          placeholder={s.picture ? "What happens in the video?" : "Describe an image or video…"}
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
      <div className="relative mt-1.5 flex flex-wrap items-center gap-1.5 px-0.5">
        {projects && (
          <Menu
            label={project ? `Project: ${project.name}` : "Project"}
            button={
              <>
                <Folder className="size-3.5" /> <span className="max-w-36 truncate">{project?.name ?? "No project"}</span>
              </>
            }
          >
            {(close) => (
              <>
                {projects.length > 0 && (
                  <div className="max-h-64 overflow-y-auto">
                    {[null, ...projects].map((p) => {
                      const on = (p?.id ?? null) === (project?.id ?? null);
                      return (
                        <MenuItem
                          key={p?.id ?? "none"}
                          active={on}
                          icon={on ? <Check className="size-4" /> : <span className="block size-4" />}
                          title={p?.name ?? "No project"}
                          note={p?.characters.map((c) => c.name).join(", ") || undefined}
                          onClick={() => {
                            set({ project: p?.id ?? null });
                            close();
                          }}
                        />
                      );
                    })}
                  </div>
                )}
                <MenuItem
                  icon={<FolderPlus className="size-4" />}
                  title="New project"
                  note={projects.length ? undefined : "Keep the same characters, setting and look"}
                  onClick={() => {
                    onNewProject?.();
                    close();
                  }}
                />
              </>
            )}
          </Menu>
        )}
        {!s.picture && (
          <>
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
          </>
        )}
        {s.kind !== "video" && !s.picture && <SizeMenu s={s} set={set} />}
        {(s.kind === "video" || s.picture) && (
          <span className={cn(chip, "hover:bg-transparent hover:text-muted-foreground")} title="Videos are 5 seconds, with their own sound">
            5 s · with sound
          </span>
        )}
        {cost && (
          <span
            className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-full bg-amber-500/10 px-3 font-mono text-[11px] text-amber-700 dark:text-amber-300"
            title="About how much GPU time this uses"
          >
            <Clock className="size-3" /> {cost}
            <span className="hidden sm:inline">of GPU</span>
          </span>
        )}
      </div>
    </form>
  );
}

/** The picture size chip: opens a ruler to pick 4, 8 or 16 megapixels. On a phone the ruler lines up with
 *  the prompt bar's left edge, so it fits; on a wider screen it sits above the chip. */
function SizeMenu({ s, set }: { s: Settings; set: (patch: Partial<Settings>) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  const pixels = s.aspect === "auto" ? null : PICTURE_PIXELS[s.megapixels][s.aspect];
  return (
    <div ref={ref} className="sm:relative">
      <button
        ref={button}
        type="button"
        aria-label={`Picture size: ${s.megapixels} megapixels`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(chip, open && "bg-muted text-foreground")}
      >
        <ImageUpscale className="size-3.5" /> <span className="tabular-nums">{s.megapixels} MP</span>
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Picture size"
          className="absolute bottom-full left-0 z-30 mb-2 w-[22rem] max-w-full rounded-2xl sm:max-w-none border border-border bg-background px-3 pt-3 pb-2.5 shadow-xl"
        >
          <div className="mb-3 flex items-baseline justify-between px-1 text-xs">
            <span className="font-medium text-foreground">Picture size</span>
            {pixels && <span className="font-mono text-[11px] text-subtle">{pixels.join(" × ")}</span>}
          </div>
          <Ruler
            stops={PICTURE_MP}
            value={s.megapixels}
            onChange={(megapixels) => set({ megapixels })}
            label="Picture size"
            show={(mp) => `${mp} MP`}
            say={(mp) => `${mp} megapixels`}
            autoFocus
          />
          <p className="mt-2.5 px-1 text-[11px] leading-4 text-subtle">
            Larger pictures take longer to make.{s.kind === "auto" && " If it makes a video, the video keeps its own size."}
          </p>
        </div>
      )}
    </div>
  );
}
