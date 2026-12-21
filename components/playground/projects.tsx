"use client";

// The Projects page: a project's characters, setting and look stay the same in everything made in it
// (lib/playground-projects.ts). The list of them, one of them with what's been made in it, and the form for
// writing one. Studio keeps which of those is showing, with what's been typed, so going to another page and
// back doesn't lose a half-written project.

import { ArrowLeft, FolderPlus, Pencil, Plus, Trash2, UserPlus, WandSparkles, X } from "lucide-react";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { deleteProject, saveProject } from "@/app/playground/actions";
import { Button } from "@/components/ui/button";
import type { LibraryItem } from "@/lib/server/library";
import { PROJECT_LIMITS as L, tidyProject, type Character, type Project, type ProjectDraft } from "@/lib/playground-projects";
import { cn } from "@/lib/utils";
import { Ask } from "./ask";
import { Heading, LibraryTile } from "./views";

export type ProjectView = { at: "list" } | { at: "one"; id: string } | { at: "edit"; id: string | null; draft: ProjectDraft };

const EMPTY: ProjectDraft = { name: "", setting: "", look: "", characters: [{ name: "", description: "" }] };
export const newProject = (): ProjectView => ({ at: "edit", id: null, draft: EMPTY });
const editProject = ({ id, name, setting, look, characters }: Project): ProjectView => ({ at: "edit", id, draft: { name, setting, look, characters } });

/** Whether there's typing in the form that leaving the page would lose. */
export function unsaved(view: ProjectView, projects: Project[]) {
  if (view.at !== "edit") return false;
  const tidy = (d: ProjectDraft) => JSON.stringify([d.name, d.setting, d.look, d.characters.filter((c) => c.name || c.description).map((c) => [c.name, c.description])]);
  return tidy(view.draft) !== tidy(projects.find((p) => p.id === view.id) ?? EMPTY);
}

const things = (n: number) => (n === 0 ? "Nothing made yet" : n === 1 ? "1 thing" : `${n} things`);
const names = (p: Project) => p.characters.map((c) => c.name).join(", ");
const dashed = "rounded-3xl border border-dashed border-border px-6 py-14 text-center";

export function Projects({
  projects,
  items,
  view,
  onView,
  onSaved,
  onDeleted,
  onUse,
  onOpen,
}: {
  /** null if they couldn't be loaded */
  projects: Project[] | null;
  items: LibraryItem[];
  view: ProjectView;
  onView: (v: ProjectView) => void;
  onSaved: (p: Project) => void;
  onDeleted: (id: string) => void;
  /** picks it in the prompt bar */
  onUse: (id: string) => void;
  onOpen: (item: LibraryItem) => void;
}) {
  if (!projects)
    return (
      <div>
        <Heading title="Projects" />
        <p className={cn(dashed, "text-sm text-muted-foreground")}>Couldn&apos;t load your projects. Reload the page to try again.</p>
      </div>
    );
  if (view.at === "edit") return <Editor key={view.id ?? "new"} view={view} onView={onView} onSaved={onSaved} />;
  const one = view.at === "one" && projects.find((p) => p.id === view.id);
  if (one) return <One key={one.id} project={one} items={items.filter((i) => i.project === one.id)} onView={onView} onDeleted={onDeleted} onUse={onUse} onOpen={onOpen} />;

  const full = projects.length >= L.projects;
  return (
    <div>
      <Heading
        title="Projects"
        note="Characters, a setting and a look that stay the same in everything you make in one."
        right={
          projects.length > 0 && (
            <Button onClick={() => onView(newProject())} disabled={full} title={full ? `You can have up to ${L.projects} projects` : undefined}>
              <Plus className="size-4" /> New project
            </Button>
          )
        }
      />
      {projects.length === 0 ? (
        <div className={dashed}>
          <p className="text-[15px]">Make a series that belongs together.</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            Describe your characters, the place and the look once. Then ask for “Maya walks into the diner”, and Odyssey Pro knows who Maya is and what the diner looks like.
          </p>
          <Button className="mt-5" onClick={() => onView(newProject())}>
            <FolderPlus className="size-4" /> New project
          </Button>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.map((p) => {
            const made = items.filter((i) => i.project === p.id);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => onView({ at: "one", id: p.id })}
                  className="group block w-full overflow-hidden rounded-2xl border border-border text-left transition-colors hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                >
                  <Cover items={made} />
                  <span className="block px-4 py-3">
                    <span className="block truncate text-[15px] font-medium">{p.name}</span>
                    <span className="block truncate text-xs text-subtle">{[names(p), things(made.length)].filter(Boolean).join(" · ")}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** The three newest things made in a project, side by side. */
function Cover({ items }: { items: LibraryItem[] }) {
  const shown = items.slice(0, 3);
  return (
    <span className="flex aspect-[5/3] gap-px bg-muted">
      {shown.map((i) =>
        i.kind === "video" ? (
          <video key={i.id} src={i.src} muted playsInline preload="metadata" className="min-w-0 flex-1 object-cover" />
        ) : (
          <img key={i.id} src={i.src} alt="" loading="lazy" className="min-w-0 flex-1 object-cover" />
        ),
      )}
    </span>
  );
}

function One({
  project: p,
  items,
  onView,
  onDeleted,
  onUse,
  onOpen,
}: {
  project: Project;
  items: LibraryItem[];
  onView: (v: ProjectView) => void;
  onDeleted: (id: string) => void;
  onUse: (id: string) => void;
  onOpen: (item: LibraryItem) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const remove = () =>
    start(async () => {
      setError(null);
      const ok = await deleteProject(p.id).then((r) => r.ok, () => false);
      if (!ok) return setError("It couldn't be deleted. Try again in a minute.");
      setAsking(false);
      onDeleted(p.id);
    });
  const said = [
    { label: "Setting", text: p.setting },
    { label: "Look", text: p.look },
  ].filter((x) => x.text);
  return (
    <div>
      <Back onClick={() => onView({ at: "list" })}>Projects</Back>
      <Heading
        title={p.name}
        note={things(items.length)}
        right={
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => onUse(p.id)}>
              <WandSparkles className="size-4" /> Make something in it
            </Button>
            <Button variant="outline" onClick={() => onView(editProject(p))}>
              <Pencil className="size-4" /> Edit
            </Button>
            <Button variant="outline" size="icon" aria-label="Delete project" title="Delete project" onClick={() => setAsking(true)}>
              <Trash2 className="size-4" />
            </Button>
          </div>
        }
      />
      {said.length + p.characters.length > 0 && (
        <dl className="mb-8 grid gap-3 sm:grid-cols-2">
          {said.map((x) => (
            <Card key={x.label} title={x.label} text={x.text} quiet />
          ))}
          {p.characters.map((c, i) => (
            <Card key={i} title={c.name} text={c.description} />
          ))}
        </dl>
      )}
      {items.length === 0 ? (
        <p className={cn(dashed, "text-sm text-muted-foreground")}>What you make in this project shows here, and in your Library.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((item) => (
            <LibraryTile key={item.id} item={item} onOpen={() => onOpen(item)} />
          ))}
        </div>
      )}
      <Ask
        open={asking}
        onCancel={() => {
          setAsking(false);
          setError(null);
        }}
        icon={<Trash2 className="size-5" />}
        title={`Delete “${p.name}”?`}
        description="Its characters, setting and look are deleted for good. What you made in it stays in your Library."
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

function Card({ title, text, quiet }: { title: string; text: string; quiet?: boolean }) {
  return (
    <div className="rounded-2xl border border-border p-4">
      <dt className={cn("text-sm", quiet ? "text-subtle" : "font-medium")}>{title}</dt>
      <dd className="mt-1 text-sm leading-6 break-words text-muted-foreground">{text}</dd>
    </div>
  );
}

function Back({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground">
      <ArrowLeft className="size-3.5" /> {children}
    </button>
  );
}

// --- writing one -----------------------------------------------------------------------------------

function Field({
  label,
  hint,
  value,
  onChange,
  max,
  placeholder,
  rows,
  autoFocus,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  max: number;
  placeholder?: string;
  /** a box this many lines tall; one line without it */
  rows?: number;
  autoFocus?: boolean;
}) {
  const id = useId();
  const length = value.trim().length;
  const over = length > max;
  const props = {
    id,
    value,
    placeholder,
    autoFocus,
    "aria-invalid": over || undefined,
    "aria-describedby": hint ? `${id}-hint` : undefined,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value),
    className: cn(
      "mt-1.5 block w-full rounded-xl border bg-transparent px-3.5 py-2.5 text-[15px] leading-6 outline-none placeholder:text-subtle",
      over ? "border-red-500" : "border-border focus:border-border-strong",
    ),
  };
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium">
          {label}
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

function Editor({ view, onView, onSaved }: { view: Extract<ProjectView, { at: "edit" }>; onView: (v: ProjectView) => void; onSaved: (p: Project) => void }) {
  const { id, draft: d } = view;
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  // what's wrong shows above the buttons, which can be well below what you were typing in
  const alert = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) alert.current?.scrollIntoView({ block: "center" });
  }, [error]);
  const set = (patch: Partial<ProjectDraft>) => {
    setError(null);
    onView({ ...view, draft: { ...d, ...patch } });
  };
  const setCharacter = (at: number, patch: Partial<Character>) => set({ characters: d.characters.map((c, i) => (i === at ? { ...c, ...patch } : c)) });
  const back: ProjectView = id ? { at: "one", id } : { at: "list" };
  const save = () => {
    const tidy = tidyProject(d);
    if ("error" in tidy) return setError(tidy.error);
    setError(null);
    start(async () => {
      const saved = await saveProject(id, tidy.draft).catch(() => ({ error: "Couldn't reach the site. Check your connection and try again." }));
      if ("error" in saved) return setError(saved.error);
      onSaved(saved.project);
      onView({ at: "one", id: saved.project.id });
    });
  };
  return (
    <form
      className="mx-auto max-w-2xl"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Back onClick={() => onView(back)}>{id ? "Back to the project" : "Projects"}</Back>
      <Heading title={id ? "Edit project" : "New project"} note="Describe what you'd see. The more exact you are, the more alike things come out." />
      <fieldset disabled={busy} className="space-y-6">
        <Field label="Name" value={d.name} onChange={(name) => set({ name })} max={L.name} placeholder="Night diner" autoFocus={!id} />
        <Field
          label="Setting"
          value={d.setting}
          onChange={(setting) => set({ setting })}
          max={L.setting}
          rows={3}
          placeholder="A 1950s roadside diner at night: red vinyl booths, a chrome counter, a pink neon sign in the window, rain outside"
          hint="Where things happen, unless you say otherwise."
        />
        <Field label="Look" value={d.look} onChange={(look) => set({ look })} max={L.look} rows={2} placeholder="35mm film, muted colours, soft grain, warm lamplight" />

        <div>
          <h2 className="text-sm font-medium">Characters</h2>
          <p className="mt-1 text-xs text-subtle">
            Age, hair, clothes, colours: whatever should stay the same. Make them up: real people and children are left out. They&apos;ll come out alike each time, not identical.
          </p>
          <ul className="mt-3 space-y-3">
            {d.characters.map((c, i) => (
              <li key={i} className="relative rounded-2xl border border-border p-4">
                <div className="space-y-4">
                  <Field label="Name" value={c.name} onChange={(name) => setCharacter(i, { name })} max={L.characterName} placeholder="Maya" />
                  <Field
                    label="What they look like"
                    value={c.description}
                    onChange={(description) => setCharacter(i, { description })}
                    max={L.description}
                    rows={3}
                    placeholder="A woman in her late 20s with short curly red hair and freckles, in a yellow raincoat over a grey jumper"
                  />
                </div>
                <button
                  type="button"
                  aria-label={`Remove ${c.name.trim() || "this character"}`}
                  title="Remove"
                  onClick={() => set({ characters: d.characters.filter((_, at) => at !== i) })}
                  className="absolute top-2.5 right-2.5 flex size-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              </li>
            ))}
          </ul>
          {d.characters.length < L.characters && (
            <Button variant="outline" size="sm" className="mt-3" onClick={() => set({ characters: [...d.characters, { name: "", description: "" }] })}>
              <UserPlus className="size-3.5" /> Add a character
            </Button>
          )}
        </div>
      </fieldset>
      {error && (
        <p ref={alert} role="alert" className="mt-6 text-sm text-red-700 dark:text-red-300">
          {error}
        </p>
      )}
      <div className="mt-6 flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save project"}
        </Button>
        <Button variant="outline" disabled={busy} onClick={() => onView(back)}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
