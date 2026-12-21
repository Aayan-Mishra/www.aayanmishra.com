"use client";

// The Projects page: a project's characters, setting and look stay the same in everything made in it
// (lib/playground-projects.ts), and it keeps reference pictures to use again. The list of them, and one of
// them: what's been made in it, with panels beside it for what stays the same. Each part is written in a
// small window of its own and saved straight away. Opening a project picks it in the prompt bar.

import { ArrowRight, ChevronDown, ChevronLeft, Clapperboard, Ellipsis, Folder, ImageIcon, ImagePlus, Images, LayoutGrid, List as ListIcon, Pencil, Plus, Search, Trash2, Upload, X } from "lucide-react";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { deleteProject, removeReference, saveProject } from "@/app/playground/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { LibraryItem } from "@/lib/server/library";
import { PROJECT_LIMITS as L, tidyProject, type KeptReference, type Project, type ProjectDraft } from "@/lib/playground-projects";
import { PROJECT_REFERENCES } from "@/lib/playground-references";
import { cn } from "@/lib/utils";
import { Ask } from "./ask";
import { faceOf, forget, fromDevice, fromLibrary, keptIn, LibraryPicker, picturesIn, RIGHTS, type Reference } from "./references";
import { Menu, MenuItem } from "./ui";
import { ago, LibraryTile } from "./views";

export type ProjectView = { at: "list" } | { at: "one"; id: string };

const things = (n: number) => (n === 0 ? "Nothing made yet" : n === 1 ? "1 thing" : `${n} things`);
const panel = "rounded-3xl border border-border bg-surface dark:bg-black/40";

/** A project with what's been made in it, newest first, and when either last changed. */
type Entry = { project: Project; made: LibraryItem[]; changed: number };
const entryOf = (project: Project, items: LibraryItem[]): Entry => {
  const made = items.filter((i) => i.project === project.id);
  return { project, made, changed: Math.max(+new Date(project.updated), ...made.map((i) => +new Date(i.madeAt))) };
};

const SORTS = {
  changed: { label: "Recently changed", by: (a: Entry, b: Entry) => b.changed - a.changed },
  newest: { label: "Newest first", by: (a: Entry, b: Entry) => +new Date(b.project.created) - +new Date(a.project.created) },
  name: { label: "Name", by: (a: Entry, b: Entry) => a.project.name.localeCompare(b.project.name) },
} as const;

type Shared = {
  items: LibraryItem[];
  view: ProjectView;
  onView: (v: ProjectView) => void;
  /** opens the window for a new one */
  onNew: () => void;
  onSaved: (p: ProjectDraft & { id: string }) => void;
  /** a picture was stored for one of its characters */
  onPictured: (project: string, r: KeptReference) => void;
  onDeleted: (id: string) => void;
  /** starts something in the prompt bar */
  onMake: (kind: "image" | "video") => void;
  onOpen: (item: LibraryItem) => void;
  onKept: (project: string, r: KeptReference) => void;
  onDropped: (project: string, r: KeptReference) => void;
  /** the references in the prompt bar, by key, and whether there's room for another */
  using: string[];
  room: boolean;
  onUse: (r: Reference) => void;
};

export function Projects({ projects, ...rest }: Shared & { /** null if they couldn't be loaded */ projects: Project[] | null }) {
  // how the list is shown stays as it was when you come back from a project
  const [sort, setSort] = useState<keyof typeof SORTS>("changed");
  const [grid, setGrid] = useState(true);
  const { items, view, onView, onNew } = rest;
  if (!projects)
    return (
      <div>
        <h1 className="mb-6 text-3xl font-medium tracking-tight">Projects</h1>
        <p className={cn(panel, "px-6 py-14 text-center text-sm text-muted-foreground")}>Couldn&apos;t load your projects. Reload the page to try again.</p>
      </div>
    );
  const one = view.at === "one" && projects.find((p) => p.id === view.id);
  if (one) return <One key={one.id} entry={entryOf(one, items)} {...rest} />;
  return <List entries={projects.map((p) => entryOf(p, items))} sort={sort} onSort={setSort} grid={grid} onGrid={setGrid} onNew={onNew} onOpen={(id) => onView({ at: "one", id })} items={items} />;
}

// --- the list --------------------------------------------------------------------------------------

/** What stands for a project: the newest picture made in it, else a video, else a reference it keeps. */
function coverOf({ project, made }: Entry, items: LibraryItem[]): { src: string; video?: boolean } | null {
  const item = made.find((i) => i.kind === "image") ?? made[0];
  if (item) return { src: item.src, video: item.kind === "video" };
  const kept = keptIn(project, items)[0]?.reference;
  return kept ? { src: kept.src } : null;
}

function Cover({ cover, className }: { cover: { src: string; video?: boolean } | null; className?: string }) {
  if (!cover)
    return (
      <span className={cn("flex items-center justify-center bg-muted text-subtle", className)}>
        <Folder className="size-[40%] max-w-6" strokeWidth={1.5} />
      </span>
    );
  return cover.video ? (
    <video src={`${cover.src}#t=0.1`} muted playsInline preload="metadata" aria-hidden className={cn("bg-muted object-cover", className)} />
  ) : (
    <img src={cover.src} alt="" loading="lazy" className={cn("bg-muted object-cover", className)} />
  );
}

/** A project's card: its cover, blurred, behind a sheet with the cover, the name and how much is in it. */
function CardFace({ cover, name, meta }: { cover: { src: string; video?: boolean } | null; name: string; meta: string }) {
  return (
    <span className="relative block aspect-[5/3] overflow-hidden rounded-2xl border border-border bg-muted text-left">
      {cover && <Cover cover={cover} className="absolute inset-0 size-full scale-150 opacity-80 blur-2xl" />}
      <span className="absolute top-[16%] right-0 bottom-0 left-[14%] flex flex-col justify-between rounded-tl-2xl border-t border-l border-border bg-background/90 p-4 transition-[top,left] duration-300 group-hover:top-[13%] group-hover:left-[12%] motion-reduce:transition-none">
        <Cover cover={cover} className="size-12 rounded-lg" />
        <span className="block min-w-0">
          <span className="block truncate text-[17px] tracking-tight">{name}</span>
          <span suppressHydrationWarning className="block truncate text-xs text-muted-foreground">
            {meta}
          </span>
        </span>
      </span>
    </span>
  );
}

function List({
  entries,
  items,
  sort,
  onSort,
  grid,
  onGrid,
  onNew,
  onOpen,
}: {
  entries: Entry[];
  items: LibraryItem[];
  sort: keyof typeof SORTS;
  onSort: (s: keyof typeof SORTS) => void;
  grid: boolean;
  onGrid: (g: boolean) => void;
  onNew: () => void;
  onOpen: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const full = entries.length >= L.projects;
  const words = query.trim().toLowerCase();
  const shown = entries
    .filter(({ project: p }) => !words || [p.name, p.setting, p.look, ...p.characters.map((c) => c.name)].some((t) => t.toLowerCase().includes(words)))
    .sort(SORTS[sort].by);
  const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground";
  const toggle = (on: boolean) => cn("flex size-9 items-center justify-center rounded-lg transition-colors", on ? "border border-border bg-muted text-foreground" : "text-muted-foreground hover:text-foreground");
  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-medium tracking-tight">Projects</h1>
        {entries.length > 0 && (
          <Button onClick={onNew} disabled={full} title={full ? `You can have up to ${L.projects} projects` : undefined}>
            <Plus className="size-4" /> New project
          </Button>
        )}
      </div>
      {entries.length === 0 ? (
        <div className={cn(panel, "flex min-h-[60vh] flex-col items-center justify-center px-6 py-14 text-center")}>
          {/* what one will look like */}
          <div aria-hidden className="w-full max-w-72">
            <CardFace cover={{ src: "/images/projects/odyssey-pro/made/bakery-640.webp" }} name="The corner bakery" meta="1 h ago · 12 things" />
          </div>
          <h2 className="mt-7 text-lg font-medium tracking-tight">No projects yet</h2>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">Keep the same characters, place and look in everything you make for one idea.</p>
          <Button className="mt-5" onClick={onNew}>
            <Plus className="size-4" /> New project
          </Button>
        </div>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <label className="flex h-9 min-w-40 flex-1 items-center gap-2 rounded-lg border border-border px-2.5 text-sm focus-within:border-border-strong sm:max-w-64">
              <Search className="size-4 shrink-0 text-muted-foreground" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a project" aria-label="Find a project" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground" />
            </label>
            <div className="ml-auto flex items-center gap-1.5">
              <Menu
                label={`Sort: ${SORTS[sort].label}`}
                side="down"
                align="right"
                className="h-9 rounded-lg text-sm"
                button={
                  <>
                    {SORTS[sort].label} <ChevronDown className="size-3.5" />
                  </>
                }
              >
                {(close) =>
                  (Object.keys(SORTS) as (keyof typeof SORTS)[]).map((k) => (
                    <MenuItem
                      key={k}
                      active={k === sort}
                      title={SORTS[k].label}
                      onClick={() => {
                        onSort(k);
                        close();
                      }}
                    />
                  ))
                }
              </Menu>
              <button type="button" aria-label="Show as cards" title="Cards" aria-pressed={grid} onClick={() => onGrid(true)} className={toggle(grid)}>
                <LayoutGrid className="size-4" />
              </button>
              <button type="button" aria-label="Show as a list" title="List" aria-pressed={!grid} onClick={() => onGrid(false)} className={toggle(!grid)}>
                <ListIcon className="size-4" />
              </button>
            </div>
          </div>
          {shown.length === 0 ? (
            <p className={cn(panel, "px-6 py-14 text-center text-sm text-muted-foreground")}>No project matches “{query.trim()}”.</p>
          ) : grid ? (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((e) => (
                <li key={e.project.id}>
                  <button type="button" onClick={() => onOpen(e.project.id)} className={cn("group block w-full rounded-2xl", focus)}>
                    <CardFace cover={coverOf(e, items)} name={e.project.name} meta={`${ago(e.changed)} · ${things(e.made.length)}`} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <ul className={cn(panel, "divide-y divide-border overflow-hidden")}>
              {shown.map((e) => (
                <li key={e.project.id}>
                  <button type="button" onClick={() => onOpen(e.project.id)} className="flex w-full items-center gap-3.5 px-4 py-3 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none">
                    <Cover cover={coverOf(e, items)} className="size-11 shrink-0 rounded-lg" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px]">{e.project.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{e.project.characters.map((c) => c.name).join(", ") || "No characters yet"}</span>
                    </span>
                    <span className="hidden shrink-0 text-xs text-muted-foreground sm:block">{things(e.made.length)}</span>
                    <span suppressHydrationWarning className="w-24 shrink-0 text-right text-xs text-muted-foreground">
                      {ago(e.changed)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

// --- one project -----------------------------------------------------------------------------------

const TABS = { all: "Everything", image: "Pictures", video: "Videos", details: "Details" } as const;
type Editing = "name" | "scene" | "delete" | { character: number | null };

function One({ entry, items, onView, onSaved, onPictured, onDeleted, onMake, onOpen, onKept, onDropped, using, room, onUse }: Omit<Shared, "view" | "onNew"> & { entry: Entry }) {
  const { project: p, made, changed } = entry;
  const [tab, setTab] = useState<keyof typeof TABS>("all");
  const [editing, setEditing] = useState<Editing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const remove = () =>
    start(async () => {
      setError(null);
      const ok = await deleteProject(p.id).then((r) => r.ok, () => false);
      if (!ok) return setError("It couldn't be deleted. Try again in a minute.");
      setEditing(null);
      onDeleted(p.id);
    });
  const shown = tab === "image" || tab === "video" ? made.filter((i) => i.kind === tab) : made;
  const close = () => setEditing(null);
  const character = editing && typeof editing === "object" ? editing : null;
  return (
    <div>
      <button type="button" onClick={() => onView({ at: "list" })} className="mb-5 -ml-1 inline-flex items-center gap-1 text-sm transition-colors hover:text-muted-foreground">
        <ChevronLeft className="size-4" /> All projects
      </button>
      <div className="flex items-center gap-4">
        <Cover cover={coverOf(entry, items)} className="size-14 shrink-0 rounded-xl border border-border sm:size-[4.5rem] sm:rounded-2xl" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-medium tracking-tight sm:text-4xl sm:leading-tight">{p.name}</h1>
          <p suppressHydrationWarning className="mt-0.5 truncate text-sm text-muted-foreground">
            {things(made.length)} · changed {ago(changed)}
          </p>
        </div>
        <Menu label="Project options" side="down" align="right" className="size-9 justify-center rounded-lg px-0" button={<Ellipsis className="size-4" />}>
          {(done) => (
            <>
              <MenuItem
                icon={<Pencil className="size-4" />}
                title="Rename"
                onClick={() => {
                  setEditing("name");
                  done();
                }}
              />
              <MenuItem
                icon={<Trash2 className="size-4" />}
                title="Delete project"
                note="What you made stays in your Library"
                onClick={() => {
                  setEditing("delete");
                  done();
                }}
              />
            </>
          )}
        </Menu>
      </div>

      <div role="group" aria-label="Show" className="mt-7 flex gap-6 overflow-x-auto border-b border-border [scrollbar-width:none]">
        {(Object.keys(TABS) as (keyof typeof TABS)[]).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={tab === k}
            onClick={() => setTab(k)}
            className={cn(
              "shrink-0 border-b py-3 text-[15px] transition-colors focus-visible:outline-none focus-visible:underline",
              tab === k ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              // the panels are beside what's made on a wide screen, and a tab of their own on a narrow one
              k === "details" && "lg:hidden",
              k === "all" && tab === "details" && "lg:border-foreground lg:text-foreground",
            )}
          >
            {TABS[k]}
          </button>
        ))}
      </div>

      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <section aria-label="Made in this project" className={cn(panel, "min-h-[24rem] p-3", tab === "details" && "hidden lg:block")}>
          {shown.length > 0 ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {shown.map((item) => (
                <LibraryTile key={item.id} item={item} onOpen={() => onOpen(item)} />
              ))}
            </div>
          ) : (
            <div className="flex min-h-[22.5rem] flex-col items-center justify-center px-4 py-8 text-center">
              <h2 className="text-lg font-medium tracking-tight">{tab === "video" ? "No videos yet" : tab === "image" ? "No pictures yet" : "Nothing made yet"}</h2>
              <p className="mt-1 max-w-xs text-sm text-muted-foreground">What you make in this project shows here, and in your Library.</p>
              <div className="mt-6 w-full max-w-xs rounded-2xl border border-border bg-background p-2">
                {tab !== "video" && <Start icon={<ImageIcon className="size-4" />} title="Make a picture" onClick={() => onMake("image")} />}
                {tab !== "image" && <Start icon={<Clapperboard className="size-4" />} title="Make a video" onClick={() => onMake("video")} />}
              </div>
            </div>
          )}
        </section>

        <aside aria-label="What stays the same" className={cn("space-y-4", tab !== "details" && "hidden lg:block")}>
          <Panel title="Characters" onAdd={p.characters.length > 0 && p.characters.length < L.characters ? () => setEditing({ character: null }) : undefined} add="Add a character">
            {p.characters.length === 0 ? (
              <Add onClick={() => setEditing({ character: null })}>Add a character</Add>
            ) : (
              <ul className="-mx-2">
                {p.characters.map((c, i) => {
                  const face = faceOf(p, c, items);
                  return (
                    <li key={i}>
                      <button type="button" title={`Edit ${c.name}`} onClick={() => setEditing({ character: i })} className={row}>
                        {face ? (
                          <img src={face} alt="" loading="lazy" className="size-10 shrink-0 rounded-lg bg-muted object-cover" />
                        ) : (
                          <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-sm font-medium uppercase">
                            {c.name.slice(0, 1)}
                          </span>
                        )}
                        <span className="min-w-0">
                          <span className="block truncate text-sm">{c.name}</span>
                          <span className="line-clamp-2 text-xs leading-4 text-muted-foreground">{c.description || "As in their picture"}</span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
          <Panel title="Setting and look">
            {!p.setting && !p.look ? (
              <Add onClick={() => setEditing("scene")}>Add a setting or look</Add>
            ) : (
              <button type="button" title="Edit the setting and look" onClick={() => setEditing("scene")} className={cn(row, "-mx-2 w-[calc(100%+1rem)] flex-col gap-2.5")}>
                {[p.setting, p.look].map(
                  (text, i) =>
                    text && (
                      <span key={i} className="block max-w-full">
                        <span className="block text-xs text-subtle">{i ? "Look" : "Setting"}</span>
                        <span className="line-clamp-4 text-sm leading-5 break-words text-muted-foreground">{text}</span>
                      </span>
                    ),
                )}
              </button>
            )}
          </Panel>
          {p.references && <References project={p} items={items} using={using} room={room} onUse={onUse} onKept={onKept} onDropped={onDropped} />}
        </aside>
      </div>

      {editing === "name" && <NameWindow project={p} onClose={close} onSaved={onSaved} />}
      {editing === "scene" && <SceneWindow project={p} onClose={close} onSaved={onSaved} />}
      {character && <CharacterWindow project={p} at={character.character} items={items} onPictured={onPictured} onClose={close} onSaved={onSaved} />}
      <Ask
        open={editing === "delete"}
        onCancel={() => {
          close();
          setError(null);
        }}
        icon={<Trash2 className="size-5" />}
        title={`Delete “${p.name}”?`}
        description={`Its characters, setting, look${p.references ? " and references" : ""} are deleted for good. What you made in it stays in your Library.`}
        action="Delete project"
        busyAction="Deleting…"
        destructive
        onAction={remove}
        busy={busy}
        error={error}
      />
    </div>
  );
}

const row = "flex w-full items-start gap-2.5 rounded-xl px-2 py-2 text-left transition-colors hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none";
const iconButton = "flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";

function Start({ icon, title, onClick }: { icon: React.ReactNode; title: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="group flex w-full items-center gap-3 rounded-xl p-2 text-left text-sm transition-colors hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none">
      <span className="grid size-8 place-items-center rounded-lg bg-muted text-muted-foreground">{icon}</span>
      <span className="flex-1">{title}</span>
      <ArrowRight className="mr-1 size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
    </button>
  );
}

/** A panel that folds away, with a button to add to it. */
function Panel({ title, onAdd, add, extra, children }: { title: string; onAdd?: () => void; add?: string; extra?: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  const id = useId();
  return (
    <section className={cn(panel, "p-4")}>
      <div className="flex items-center gap-0.5">
        <h2 className="flex-1 text-sm font-medium">{title}</h2>
        {onAdd && (
          <button type="button" aria-label={add} title={add} onClick={onAdd} className={iconButton}>
            <Plus className="size-4" />
          </button>
        )}
        {extra}
        <button type="button" aria-label={`${open ? "Hide" : "Show"} ${title.toLowerCase()}`} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className={iconButton}>
          <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
        </button>
      </div>
      <div id={id} hidden={!open} className="mt-2.5">
        {children}
      </div>
    </section>
  );
}

function Add({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="group flex w-full items-center gap-3 text-left text-sm text-muted-foreground transition-colors hover:text-foreground">
      <span className="grid size-8 place-items-center rounded-lg bg-muted">
        <Plus className="size-4" />
      </span>
      {children}
    </button>
  );
}

// --- its references --------------------------------------------------------------------------------

/** Keeps a picture in a project (app/playground/references), as a reference or for one of its characters. */
async function keep(project: string, picture: Reference, forCharacter = false): Promise<{ reference: KeptReference } | { error: string }> {
  const form = new FormData();
  form.append("project", project);
  if (forCharacter) form.append("for", "character");
  if ("item" in picture) form.append("item", picture.item);
  else if ("file" in picture) form.append("reference", picture.file, "reference.jpg");
  try {
    const res = await fetch("/playground/references", { method: "POST", body: form });
    const said = (await res.json()) as { reference: KeptReference } | { error: string };
    return "reference" in said || said.error ? said : { error: "It couldn't be added. Try again in a minute." };
  } catch {
    return { error: "Couldn't reach the site. Check your connection and try again." };
  }
}

function References({ project: p, items, using, room, onUse, onKept, onDropped }: { project: Project } & Pick<Shared, "items" | "using" | "room" | "onUse" | "onKept" | "onDropped">) {
  const file = useRef<HTMLInputElement>(null);
  const [picking, setPicking] = useState(false);
  const [over, setOver] = useState(false);
  const [adding, setAdding] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<KeptReference | null>(null);
  const [busy, start] = useTransition();
  const kept = keptIn(p, items);
  const left = PROJECT_REFERENCES - (p.references?.length ?? 0) - adding;

  const addAll = async (pictures: (() => Promise<Reference>)[]) => {
    const some = pictures.slice(0, Math.max(0, left));
    setProblem(pictures.length > some.length ? `A project keeps up to ${PROJECT_REFERENCES} references.` : null);
    setAdding((n) => n + some.length);
    // one after another, so they're kept in the order they were picked
    for (const open of some) {
      const picture = await open().catch(() => null);
      const said = picture ? await keep(p.id, picture) : { error: "A picture couldn't be opened. Try a JPEG, PNG or WebP." };
      if (picture) forget(picture);
      setAdding((n) => n - 1);
      if ("error" in said) setProblem(said.error);
      else onKept(p.id, said.reference);
    }
  };
  const addFiles = (files: File[]) => files.length > 0 && void addAll(files.map((f) => () => fromDevice(f)));
  const drop = (r: KeptReference) =>
    start(async () => {
      const ok = await removeReference(r.id).then((x) => x.ok, () => false);
      if (!ok) return setProblem("It couldn't be taken out. Try again in a minute.");
      setLeaving(null);
      setProblem(null);
      onDropped(p.id, r);
    });

  const pictures = items.filter((i) => i.kind === "image" && !p.references?.some((r) => r.item === i.id));
  const menu = (button: React.ReactNode, className: string, align: "left" | "right") => (
    <Menu label="Add references" side="down" align={align} className={className} button={button}>
      {(close) => (
        <>
          <MenuItem
            icon={<Upload className="size-4" />}
            title="Upload pictures"
            note="Or drop them here"
            onClick={() => {
              file.current?.click();
              close();
            }}
          />
          {pictures.length > 0 && (
            <MenuItem
              icon={<Images className="size-4" />}
              title="From your Library"
              note="Pictures you've made"
              onClick={() => {
                setPicking(true);
                close();
              }}
            />
          )}
        </>
      )}
    </Menu>
  );
  const empty = kept.length + adding === 0;
  return (
    <div
      // dropped here they're kept in the project, not put in the prompt bar (./composer.tsx)
      data-drop-zone
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(false);
        addFiles(picturesIn(e.dataTransfer.files));
      }}
      className={cn("rounded-3xl", over && "outline-2 outline-offset-2 outline-foreground")}
    >
      <Panel title="References" extra={!empty && left > 0 && menu(<Plus className="size-4" />, "size-7 justify-center rounded-lg border-transparent px-0", "right")}>
        {empty ? (
          <div className="rounded-2xl bg-muted px-4 py-5 text-center">
            <p className="text-sm leading-5 text-muted-foreground">Drop in pictures to use again throughout this project.</p>
            <div className="mt-3 flex justify-center">{menu(<><ImagePlus className="size-3.5" /> Add references</>, "h-9 bg-background text-sm text-foreground", "right")}</div>
          </div>
        ) : (
          <>
            <ul className="grid grid-cols-4 gap-2">
              {kept.map(({ kept: r, reference }, i) => {
                const on = using.includes(reference.key);
                return (
                  <li key={r.id} className="group relative">
                    <button
                      type="button"
                      aria-pressed={on}
                      aria-label={`Reference ${i + 1}: ${on ? "take out of the prompt" : "use in the prompt"}`}
                      title={on ? "In the prompt bar. Click to take it out." : room ? "Use it in the prompt bar" : "The prompt bar has as many as it can"}
                      disabled={!on && !room}
                      onClick={() => onUse(reference)}
                      className={cn(
                        "block aspect-square w-full overflow-hidden rounded-xl bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground disabled:opacity-50",
                        on && "outline-2 outline-offset-2 outline-foreground",
                      )}
                    >
                      <img src={reference.src} alt="" loading="lazy" className="size-full object-cover" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Take reference ${i + 1} out of the project`}
                      title="Take out of the project"
                      disabled={busy}
                      // one from your device is only kept here, so it asks first
                      onClick={() => (r.item ? drop(r) : setLeaving(r))}
                      className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full border border-border bg-background text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:text-foreground focus-visible:opacity-100 pointer-coarse:size-6 pointer-coarse:opacity-100"
                    >
                      <X className="size-3" />
                    </button>
                  </li>
                );
              })}
              {Array.from({ length: adding }, (_, i) => (
                <li key={`adding-${i}`} aria-label="Adding a picture" className="aspect-square animate-pulse rounded-xl bg-muted" />
              ))}
            </ul>
            <p className="mt-3 text-xs leading-4 text-muted-foreground">Pick one to use it in what you make next.</p>
          </>
        )}
        {problem && (
          <p role="status" className="mt-2 text-xs leading-4 text-amber-700 dark:text-amber-300">
            {problem}
          </p>
        )}
        <p className="mt-2 text-xs leading-4 text-subtle">{RIGHTS}</p>
      </Panel>
      <input
        ref={file}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        hidden
        onChange={(e) => {
          const files = picturesIn(e.target.files);
          e.target.value = ""; // so the same one can be picked again
          addFiles(files);
        }}
      />
      <LibraryPicker
        open={picking}
        title="Pick from your Library"
        choices={pictures.map((i) => ({ reference: { key: i.id, src: i.src, item: i.id }, label: i.prompt }))}
        room={left}
        onCancel={() => setPicking(false)}
        onPick={(picked) => {
          setPicking(false);
          void addAll(picked.map((r) => async () => r));
        }}
      />
      <Ask
        open={!!leaving}
        onCancel={() => setLeaving(null)}
        icon={<Trash2 className="size-5" />}
        title="Take this picture out?"
        description="It's only kept in this project, so it's deleted for good. What you've made with it stays."
        action="Take it out"
        busyAction="Taking it out…"
        destructive
        onAction={() => leaving && drop(leaving)}
        busy={busy}
      />
    </div>
  );
}

// --- the windows for writing its parts -------------------------------------------------------------

function Field({ label, hint, value, onChange, max, placeholder, rows, required }: { label: string; hint?: string; value: string; onChange: (v: string) => void; max: number; placeholder?: string; /** a box this many lines tall; one line without it */ rows?: number; required?: boolean }) {
  const id = useId();
  const length = value.trim().length;
  const over = length > max;
  const props = {
    id,
    value,
    placeholder,
    "aria-required": required || undefined,
    "aria-invalid": over || undefined,
    "aria-describedby": hint ? `${id}-hint` : undefined,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value),
    className: cn(
      "mt-1.5 block w-full rounded-xl border bg-transparent px-3.5 py-2.5 text-[15px] leading-6 outline-none placeholder:text-subtle",
      over ? "border-red-500" : "border-border focus:border-foreground",
    ),
  };
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
          {required && (
            <span aria-hidden className="text-red-600 dark:text-red-400">
              {" "}
              *
            </span>
          )}
        </label>
        {/* the count, once it's close to the limit */}
        {length > max * 0.8 && (
          <span className={cn("font-mono text-[11px] tabular-nums", over ? "text-red-700 dark:text-red-300" : "text-subtle")}>
            {length}/{max}
          </span>
        )}
      </div>
      {rows ? <textarea rows={rows} {...props} className={cn(props.className, "resize-y")} /> : <input type="text" autoComplete="off" {...props} />}
      {hint && (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-subtle">
          {hint}
        </p>
      )}
    </div>
  );
}

/** A window for writing one part of a project, which saves the whole project with it. Once something has
 *  been typed, only its own buttons close it, so a stray click doesn't lose it. */
function Write({
  id,
  title,
  note,
  draft,
  before,
  changed,
  ready = true,
  action = "Save",
  busyAction = "Saving…",
  onClose,
  onSaved,
  without,
  children,
}: {
  /** the project, or null for a new one */
  id: string | null;
  title: string;
  note: string;
  draft: ProjectDraft;
  /** what's to do first, if anything, and what's then saved in place of `draft` */
  before?: () => Promise<{ draft: ProjectDraft } | { error: string }>;
  changed: boolean;
  ready?: boolean;
  action?: string;
  busyAction?: string;
  onClose: () => void;
  onSaved: (p: ProjectDraft & { id: string }) => void;
  /** a button that saves it without this part */
  without?: { label: string; draft: ProjectDraft };
  children: React.ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  // where the keyboard was, to go back there
  const [from] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  useEffect(() => () => from?.focus?.(), [from]);
  const save = (d: ProjectDraft, first?: typeof before) => {
    setError(null);
    start(async () => {
      const done = first ? await first() : { draft: d };
      if ("error" in done) return setError(done.error);
      const tidy = tidyProject(done.draft);
      if ("error" in tidy) return setError(tidy.error);
      const saved = await saveProject(id, tidy.draft).catch(() => ({ error: "Couldn't reach the site. Check your connection and try again." }));
      if ("error" in saved) return setError(saved.error);
      onSaved(saved.project);
      onClose();
    });
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent dismissible={!changed && !busy}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (ready && !busy) save(draft, before);
          }}
        >
          <DialogHeader className="pr-8">
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{note}</DialogDescription>
          </DialogHeader>
          <fieldset disabled={busy} className="mt-5 space-y-5">
            {children}
          </fieldset>
          {error && (
            <p role="alert" className="mt-4 text-sm text-red-700 dark:text-red-300">
              {error}
            </p>
          )}
          <DialogFooter>
            {without && (
              <Button variant="ghost" className="sm:mr-auto" disabled={busy} onClick={() => save(without.draft)}>
                {without.label}
              </Button>
            )}
            <Button variant="outline" disabled={busy} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !ready}>
              {busy ? busyAction : action}
            </Button>
          </DialogFooter>
          {/* last, so the keyboard starts in the first box */}
          <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="absolute top-4 right-4 flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
            <X className="size-4" />
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const draftOf = ({ name, setting, look, characters }: ProjectDraft): ProjectDraft => ({ name, setting, look, characters });
type Window = { project: Project; onClose: () => void; onSaved: (p: ProjectDraft & { id: string }) => void };

/** Makes a project: only its name to start with. */
export function NewProject({ onClose, onSaved }: Omit<Window, "project">) {
  const [name, setName] = useState("");
  return (
    <Write
      id={null}
      title="Create a new project"
      note="Keep its characters, setting, look and references in one place."
      draft={{ name, setting: "", look: "", characters: [] }}
      changed={!!name.trim()}
      ready={!!name.trim()}
      action="Create"
      busyAction="Creating…"
      onClose={onClose}
      onSaved={onSaved}
    >
      <Field label="Name" required value={name} onChange={setName} max={L.name} placeholder="Project name" />
    </Write>
  );
}

function NameWindow({ project: p, ...rest }: Window) {
  const [name, setName] = useState(p.name);
  return (
    <Write id={p.id} title="Rename project" note="What you've made in it stays as it is." draft={{ ...draftOf(p), name }} changed={name.trim() !== p.name} ready={!!name.trim()} {...rest}>
      <Field label="Name" required value={name} onChange={setName} max={L.name} placeholder="Project name" />
    </Write>
  );
}

function SceneWindow({ project: p, ...rest }: Window) {
  const [setting, setSetting] = useState(p.setting);
  const [look, setLook] = useState(p.look);
  return (
    <Write id={p.id} title="Setting and look" note="Describe what you'd see. The more exact you are, the more alike things come out." draft={{ ...draftOf(p), setting, look }} changed={setting.trim() !== p.setting || look.trim() !== p.look} {...rest}>
      <Field
        label="Setting"
        value={setting}
        onChange={setSetting}
        max={L.setting}
        rows={4}
        placeholder="A 1950s roadside diner at night: red vinyl booths, a chrome counter, a pink neon sign in the window, rain outside"
        hint="Where things happen, unless you say otherwise."
      />
      <Field label="Look" value={look} onChange={setLook} max={L.look} rows={2} placeholder="35mm film, muted colours, soft grain, warm lamplight" />
    </Write>
  );
}

function CharacterWindow({ project: p, at, items, onPictured, onClose, onSaved }: Window & { at: number | null } & Pick<Shared, "items" | "onPictured">) {
  const old = at === null ? null : p.characters[at];
  const oldFace = old ? faceOf(p, old, items) : undefined;
  const [name, setName] = useState(old?.name ?? "");
  const [description, setDescription] = useState(old?.description ?? "");
  const [picture, setPicture] = useState<Reference | null>(old?.picture && oldFace ? { key: old.picture, src: oldFace, kept: old.picture } : null);
  /** a picture from the device is being got ready, so it can't be saved yet */
  const [opening, setOpening] = useState(false);
  const [picking, setPicking] = useState(false);
  const [over, setOver] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  /** one that's been stored, until the character is saved with it */
  const stored = useRef<string | null>(null);
  /** the ones opened from the device here, to let go of at the end */
  const opened = useRef<Reference[]>([]);
  useEffect(() => () => opened.current.forEach(forget), []);

  const withPicture = (id: string | undefined): ProjectDraft => {
    const c = { name, description, ...(id && { picture: id }) };
    return { ...draftOf(p), characters: old ? p.characters.map((x, i) => (i === at ? c : x)) : [...p.characters, c] };
  };
  const kept = picture && "kept" in picture ? picture.kept : undefined;
  /** stores a new picture, so the character can be saved with its id */
  const before = async () => {
    if (!picture || kept) return { draft: withPicture(kept) };
    const said = await keep(p.id, picture, true);
    if ("error" in said) return said;
    const { id } = said.reference;
    stored.current = id;
    onPictured(p.id, said.reference);
    setPicture({ key: id, src: picture.src, kept: id });
    return { draft: withPicture(id) };
  };
  const close = () => {
    // stored, but the character wasn't saved with it
    const id = stored.current;
    if (id && !p.characters.some((c) => c.picture === id)) void removeReference(id).catch(() => {});
    onClose();
  };
  const open = async (files: File[]) => {
    if (!files.length || opening) return;
    setOpening(true);
    const r = await fromDevice(files[0]).catch(() => null);
    setOpening(false);
    setProblem(r ? null : "That picture couldn't be opened. Try a JPEG, PNG or WebP.");
    if (!r) return;
    opened.current.push(r);
    setPicture(r);
  };
  const pictures = items.filter((i) => i.kind === "image");
  return (
    <>
      <Write
        id={p.id}
        title={old ? `Edit ${old.name}` : "Add a character"}
        note={
          p.pictures
            ? "Give them a picture, a description, or both. Someone you've made up works best. They'll come out alike each time, not identical."
            : "Age, hair, clothes, colours: whatever should stay the same. Make them up: real people and children are left out. They'll come out alike each time, not identical."
        }
        draft={withPicture(kept)}
        before={before}
        changed={name.trim() !== (old?.name ?? "") || description.trim() !== (old?.description ?? "") || opening || (picture?.key ?? null) !== (oldFace ? old!.picture : null)}
        ready={!opening && !!name.trim() && !!(description.trim() || picture)}
        action={old ? "Save" : "Add"}
        busyAction={old ? "Saving…" : "Adding…"}
        without={old ? { label: "Remove", draft: { ...draftOf(p), characters: p.characters.filter((_, i) => i !== at) } } : undefined}
        onClose={close}
        onSaved={(saved) => {
          stored.current = null;
          onSaved(saved);
        }}
      >
        <Field label="Name" required value={name} onChange={setName} max={L.characterName} placeholder="Maya" />
        {p.pictures && (
          <div
            role="group"
            aria-label="Picture"
            data-drop-zone
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes("Files")) return;
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
            onDrop={(e) => {
              if (!e.dataTransfer.types.includes("Files")) return;
              e.preventDefault();
              setOver(false);
              void open(picturesIn(e.dataTransfer.files));
            }}
          >
            <p className="text-sm font-medium">Picture</p>
            <div className="mt-1.5 flex items-start gap-3.5">
              <button
                type="button"
                aria-label={picture ? "Change their picture" : "Upload a picture"}
                onClick={() => file.current?.click()}
                className={cn(
                  "grid size-24 shrink-0 place-items-center overflow-hidden rounded-2xl bg-muted text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground",
                  over && "outline-2 outline-offset-2 outline-foreground",
                  opening && "animate-pulse",
                )}
              >
                {picture ? <img src={picture.src} alt="" className="size-full object-cover" /> : <ImagePlus className="size-5" />}
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap gap-1.5">
                  <Button variant="outline" size="sm" onClick={() => file.current?.click()}>
                    Upload
                  </Button>
                  {pictures.length > 0 && (
                    <Button variant="outline" size="sm" onClick={() => setPicking(true)}>
                      From your Library
                    </Button>
                  )}
                  {picture && (
                    <Button variant="ghost" size="sm" onClick={() => setPicture(null)}>
                      Take out
                    </Button>
                  )}
                </div>
                <p className="mt-2 text-xs leading-4 text-muted-foreground">Used whenever you name them. {RIGHTS}</p>
                {opening && (
                  <p role="status" className="mt-1.5 text-xs leading-4 text-muted-foreground">
                    Getting the picture ready…
                  </p>
                )}
                {problem && !opening && (
                  <p role="status" className="mt-1.5 text-xs leading-4 text-amber-700 dark:text-amber-300">
                    {problem}
                  </p>
                )}
              </div>
            </div>
            <input
              ref={file}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={(e) => {
                const files = picturesIn(e.target.files);
                e.target.value = ""; // so the same one can be picked again
                void open(files);
              }}
            />
          </div>
        )}
        <Field
          label="What they look like"
          required={!picture}
          value={description}
          onChange={setDescription}
          max={L.description}
          rows={4}
          placeholder="A woman in her late 20s with short curly red hair and freckles, in a yellow raincoat over a grey jumper"
          hint={p.pictures && picture ? "Optional with a picture. A video that starts from another picture only goes by this." : undefined}
        />
      </Write>
      <LibraryPicker
        open={picking}
        title="Pick from your Library"
        note={`Pick a picture that shows ${name.trim() || "them"} clearly.`}
        choices={pictures.map((i) => ({ reference: fromLibrary(i), label: i.prompt }))}
        room={1}
        onCancel={() => setPicking(false)}
        onPick={([r]) => {
          setPicking(false);
          setProblem(null);
          setPicture(r);
        }}
      />
    </>
  );
}
