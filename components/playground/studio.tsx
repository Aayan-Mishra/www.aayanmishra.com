"use client";

// Odyssey Playground: its own full-screen app, in the Playground's frame (./shell.tsx), with its pages and
// the prompt bar floating at the bottom. What you send is made with Odyssey Pro (./making.ts) and saved to
// your Library (lib/server/library.ts); videos there can be redrawn at 2K once that's switched on. Anything
// still being made when you last left is picked up again (lib/server/running.ts), and you can say how each
// thing came out (./rate.tsx). Today's
// GPU time is checked every minute, and after anything starts or finishes. Until someone has accepted the
// policies (./agree.tsx), that's all they're asked to do. Deleting, and redrawing at 2K, ask first in the
// Playground's own dialogs (./ask.tsx).

import { Clock, Sparkles } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { deleteItem, rateItem } from "@/app/playground/actions";
import type { LibraryItem } from "@/lib/server/library";
import type { Viewer as Person } from "@/lib/server/playground-access";
import type { Unfinished } from "@/lib/server/running";
import type { BenchData } from "@/lib/bench";
import { DEFAULT_MP, isMegapixels } from "@/lib/picture-size";
import { shapeOf, type KeptReference, type Project, type ProjectDraft } from "@/lib/playground-projects";
import type { Rating } from "@/lib/playground-ratings";
import { MAX_REFERENCES, sizeWith } from "@/lib/playground-references";
import { Agree } from "./agree";
import { Ask, AskDelete } from "./ask";
import { castOf, Composer, withReferences, type Aspect, type Settings, type SetSettings } from "./composer";
import { Explore, type BannerAction } from "./explore";
import { follow, run, type Job, type Make, type MakeState, type Start } from "./making";
import { NewProject, Projects, type ProjectView } from "./projects";
import { fromLibrary, type Reference } from "./references";
import { Shell, type GpuLeft, type Page } from "./shell";
import { Benchmark, Create, Library, Viewer } from "./views";

/** how often the GPU time left is checked while the page is open */
const GPU_CHECK_MS = 60_000;

/** A project once a Library picture it kept, or one of its characters had, has been deleted. */
const withoutItem = (p: Project, item: string): Project => {
  const face = p.pictures?.find((k) => k.item === item)?.id;
  return {
    ...p,
    ...(p.references && { references: p.references.filter((r) => r.item !== item) }),
    ...(face && { pictures: p.pictures!.filter((k) => k.id !== face), characters: p.characters.map(({ picture, ...c }) => (picture && picture !== face ? { ...c, picture } : c)) }),
  };
};

const ASPECTS: readonly string[] = ["auto", "landscape", "square", "portrait"] satisfies Aspect[];

/** Something the server found still being made, as Create shows it, and what to check on it with. */
function pickedUp(u: Unfinished, items: LibraryItem[]): { job: Job; shown: Omit<Make, keyof MakeState> } {
  const picture = u.what === "2k" ? undefined : items.find((i) => i.id === u.from);
  return {
    job: { job: u.job, ticket: u.ticket, echo: u.echo, started: u.started, twoK: u.what === "2k" },
    shown: {
      key: u.job,
      prompt: u.prompt,
      kind: u.what === "either" ? "auto" : u.what === "2k" ? "video" : u.what,
      aspect: u.what === "2k" ? "landscape" : picture ? shapeOf(picture.width, picture.height) : ASPECTS.includes(u.aspect ?? "") ? (u.aspect as Aspect) : "auto",
      megapixels: isMegapixels(u.megapixels) ? u.megapixels : undefined,
      started: u.started,
      from: u.what === "2k" ? u.from : undefined,
      picture,
      project: u.project,
      resumed: true,
      // its pictures from the device went with the page it was started on
      once: u.references > 0 || (!!u.from && u.what !== "2k" && !picture),
    },
  };
}

export function Studio({
  viewer,
  waiting,
  library,
  running,
  ratings: rated,
  projects: loaded,
  keeps,
  gpu,
  twoK,
  closed,
  start,
  agreed,
  bench,
}: {
  viewer: Person;
  waiting: number;
  /** null if it couldn't be loaded */
  library: { items: LibraryItem[]; limit: number } | null;
  /** what was still being made when they last left; null if that can't be told, so leaving would lose it */
  running: Unfinished[] | null;
  /** how they said their things came out, by id; null until ratings are set up, and then they aren't asked */
  ratings: Record<string, Rating> | null;
  /** your projects; null if they couldn't be loaded, missing until they're set up */
  projects?: Project[] | null;
  /** whether projects can keep references */
  keeps?: boolean;
  gpu: GpuLeft;
  /** whether videos can be redrawn at 2K (ODYSSEY_QUALITY) */
  twoK: boolean;
  /** why nothing can be made right now, if that's so */
  closed?: string;
  /** the page to open on, and a search, from the address (?page=, ?q=), as other Playground pages link here */
  start?: { page?: Page; q?: string };
  /** whether they've accepted the policies as they are now */
  agreed: boolean;
  /** the benchmark's latest results, for the Benchmark page */
  bench: BenchData;
}) {
  const [page, setPage] = useState<Page>(
    start?.q || (start?.page === "projects" && loaded === undefined) ? "explore" : (start?.page ?? (running?.length ? "create" : "explore")),
  );
  const [query, setQuery] = useState(start?.q ?? "");
  const [s, setS] = useState<Settings>({ prompt: "", kind: "auto", aspect: "auto", megapixels: DEFAULT_MP, project: null, picture: null, references: [] });
  const set: SetSettings = (patch) => setS((old) => ({ ...old, ...(typeof patch === "function" ? patch(old) : patch) }));
  const [items, setItems] = useState(library?.items ?? null);
  const used = (items ?? []).reduce((n, i) => n + i.bytes, 0);
  const [ratings, setRatings] = useState(rated);
  const [projects, setProjects] = useState(loaded);
  const [projectView, setView] = useState<ProjectView>({ at: "list" });
  const [creating, setCreating] = useState(false);
  const [makes, setMakes] = useState<Make[]>([]);
  const [open, setOpen] = useState<LibraryItem | null>(null);
  const [gpuNow, setGpu] = useState(gpu);
  const [agreedNow, setAgreed] = useState(agreed);
  const [deleting, setDeleting] = useState<LibraryItem | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletingNow, startDelete] = useTransition();
  /** the 2K video being asked about, and what's being said: go ahead?, or why it can't */
  const [twoKAsk, setTwoKAsk] = useState<{ item: LibraryItem; say: "confirm" | "share" | "time" } | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const main = useRef<HTMLElement>(null);

  // today's GPU time: every minute while the page is in front, and when it comes back to the front
  const checkGpu = useCallback(async () => {
    try {
      const res = await fetch("/playground/gpu", { cache: "no-store" });
      if (res.ok) setGpu(((await res.json()) as { gpu: GpuLeft }).gpu);
    } catch {}
  }, []);
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && void checkGpu(), GPU_CHECK_MS);
    const back = () => document.visibilityState === "visible" && void checkGpu();
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", back);
    };
  }, [checkGpu]);

  // ⌘K / Ctrl+K: search
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPage("explore");
        search.current?.focus();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  /** Shows the list of projects, or one of them, which is then the one the prompt bar makes things in (until
   *  you go back to the list). */
  const setProjectView = (v: ProjectView) => {
    if (v.at === "one") set({ project: v.id });
    else if (projectView.at === "one") set((old) => ({ project: old.project === projectView.id ? null : old.project }));
    setView(v);
    main.current?.scrollTo({ top: 0 });
  };
  const go = (p: Page) => {
    // choosing Projects again goes back to the list
    if (p === "projects" && page === "projects") setProjectView({ at: "list" });
    // coming back to a project, it's the one in the prompt bar again
    else if (p === "projects" && projectView.at === "one") set({ project: projectView.id });
    setPage(p);
    main.current?.scrollTo({ top: 0 });
  };
  const focusPrompt = () => document.getElementById("playground-prompt")?.focus();

  // why the prompt bar can't send right now: the server's reason, or not enough GPU time left today
  const needs = gpuNow?.needs;
  let why = closed ?? (agreedNow ? undefined : "Accept the policies first.");
  if (!why && gpuNow && needs) {
    // their own share is what runs out first (unless the time everyone shares is lower today)
    const mine = gpuNow.share && gpuNow.minutes >= gpuNow.share.left ? gpuNow.share : null;
    if (gpuNow.minutes < needs.image)
      why = mine
        ? `You've used your ${mine.of} min of GPU time for today. It fills up again ${gpuNow.back}.`
        : `Out of GPU time for today. It fills up again ${gpuNow.back}.`;
    else if ((s.kind !== "image" || s.picture) && gpuNow.minutes < needs.video)
      why = `There's only enough ${mine ? "of your " : ""}GPU time left today for a picture. ${s.picture ? "Come" : "Switch to Image, or come"} back ${gpuNow.back}.`;
  }
  const cost = needs && (s.kind === "video" || s.picture ? `about ${needs.video} min` : s.kind === "image" ? `about ${needs.image} min` : `up to ${needs.video} min`);

  /** Shows something being made in Create, step by step as `go` reports them, and adds it to the Library when
   *  it's saved. */
  const track = useCallback(
    (base: Omit<Make, keyof MakeState>, first: MakeState, go: (update: (state: MakeState) => void) => Promise<void>) => {
      const at = (state: MakeState): Make => ({ ...base, ...state });
      setMakes((old) => (old.some((m) => m.key === base.key) ? old.map((m) => (m.key === base.key ? at(first) : m)) : [at(first), ...old]));
      let counted = false;
      void go((state) => {
        setMakes((old) => old.map((m) => (m.key === base.key ? at(state) : m)));
        // once it has started (or failed to), the GPU time left has changed
        if (!counted || state.phase !== "making") {
          counted = true;
          void checkGpu();
        }
        if (state.phase === "done") setItems((old) => [state.item, ...(old ?? []).filter((i) => i.id !== state.item.id)]);
      });
    },
    [checkGpu],
  );
  /** Starts it. */
  const begin = (what: Start, shown: Pick<Make, "prompt" | "kind" | "aspect" | "megapixels" | "from" | "picture" | "references" | "project">, key: string = crypto.randomUUID()) =>
    track({ key, ...shown, started: Date.now() }, { phase: "making", stage: "starting" }, (update) => run(what, update));
  /** Carries on checking on something that has already started. */
  const pickUp = useCallback((job: Job, shown: Omit<Make, keyof MakeState>) => track(shown, { phase: "making", stage: "waiting" }, (update) => follow(job, update, true)), [track]);
  // what was still being made when they last left, oldest first so the newest ends up on top
  const [left] = useState(() => (running ?? []).map((u) => pickedUp(u, library?.items ?? [])).reverse());
  const [pickingUp, setPickingUp] = useState(left.length > 0);
  useEffect(() => {
    for (const { job, shown } of left) pickUp(job, shown);
    setPickingUp(false);
  }, [left, pickUp]);
  /** Starts something new, as it's described. */
  const make = (
    { prompt, kind, aspect, megapixels = DEFAULT_MP, project, picture, references }: Pick<Make, "prompt" | "kind" | "aspect" | "megapixels" | "project" | "picture" | "references">,
    key?: string,
  ) =>
    begin(
      { action: "make", prompt, kind, aspect, megapixels, ...(project && { project }), ...(picture && { picture: picture.id }), ...(references?.length && { references }) },
      { prompt, kind, aspect, megapixels, project, picture, references },
      key,
    );
  const send = () => {
    const prompt = s.prompt.trim();
    if (!prompt || why) return;
    const { picture, references } = s;
    // a project deleted since it was picked isn't sent
    const picked = projects?.find((p) => p.id === s.project);
    const project = picked?.id;
    const megapixels = sizeWith(references.length + castOf(s, picked).length, s.megapixels);
    if (picture) make({ prompt, kind: "video", aspect: shapeOf(picture.width, picture.height), megapixels, project, picture });
    else make({ prompt, kind: s.kind, aspect: s.aspect, megapixels, project, references });
    set({ prompt: "", picture: null, references: [] });
    go("create");
  };
  const makeTwoK = (item: LibraryItem, key?: string) => {
    begin({ action: "2k", id: item.id }, { prompt: item.prompt, kind: "video", aspect: "landscape", from: item.id }, key);
    setOpen(null);
    go("create");
  };
  const askTwoK = (item: LibraryItem) => {
    if (gpuNow?.share && needs?.twoK && gpuNow.share.of < needs.twoK) return setTwoKAsk({ item, say: "share" });
    if (gpuNow && needs?.twoK && gpuNow.minutes < needs.twoK) return setTwoKAsk({ item, say: "time" });
    setTwoKAsk({ item, say: "confirm" });
  };
  const retry = (key: string) => {
    const m = makes.find((x) => x.key === key);
    if (!m || m.phase !== "error") return;
    const { phase: _phase, error: _error, retry: _retry, job, ...shown } = m;
    // it may still be going: check on it, rather than make it again
    if (job) pickUp(job, { ...shown, resumed: true });
    else if (m.from) begin({ action: "2k", id: m.from }, { prompt: m.prompt, kind: m.kind, aspect: m.aspect, from: m.from }, key);
    else make(m, key);
  };
  /** Puts a picture in the prompt bar for a video to start from, in the project it's in. */
  const videoFrom = (item: LibraryItem) => {
    setOpen(null);
    set({ picture: item, references: [], ...(item.project && { project: item.project }) });
    focusPrompt();
  };
  /** Adds a picture to the references in the prompt bar, in the project it's in. */
  const refer = (item: LibraryItem) => {
    setOpen(null);
    set((old) => ({ ...withReferences([fromLibrary(item)])(old), ...(item.project && { project: item.project }) }));
    focusPrompt();
  };
  /** Puts a reference in the prompt bar, or takes it out if it's in already. */
  const useReference = (r: Reference) => {
    set((old) => (old.references.some((o) => o.key === r.key) ? { references: old.references.filter((o) => o.key !== r.key) } : withReferences([r])(old)));
    focusPrompt();
  };
  const projectSaved = (p: ProjectDraft & { id: string }) => {
    const now = new Date().toISOString();
    setProjects((old) => {
      const was = old?.find((x) => x.id === p.id) ?? { created: now, ...(keeps && { references: [], pictures: [] }) };
      // its characters' old pictures are deleted once they're not used
      const pictures = was.pictures?.filter((k) => p.characters.some((c) => c.picture === k.id));
      return [{ ...was, ...p, updated: now, ...(pictures && { pictures }) }, ...(old ?? []).filter((x) => x.id !== p.id)];
    });
  };
  /** A project's references, changed: one kept (again, if it was there already) or taken out. */
  const setKept = (project: string, change: (old: KeptReference[]) => KeptReference[]) =>
    setProjects((old) => old && old.map((p) => (p.id === project ? { ...p, updated: new Date().toISOString(), references: change(p.references ?? []) } : p)));
  /** A picture stored for one of a project's characters, who's about to be saved with it. */
  const pictured = (project: string, r: KeptReference) =>
    setProjects((old) => old && old.map((p) => (p.id === project ? { ...p, pictures: [...(p.pictures ?? []).filter((k) => k.id !== r.id), r] } : p)));
  const projectDeleted = (id: string) => {
    setProjects((old) => (old ?? []).filter((p) => p.id !== id));
    setItems((old) => old && old.map((i) => (i.project === id ? { ...i, project: undefined } : i)));
    setProjectView({ at: "list" });
  };
  // deleting asks first (AskDelete), then deletes it from the Library and its file
  const remove = (item: LibraryItem) => {
    setDeleteError(null);
    setDeleting(item);
  };
  const reallyRemove = (item: LibraryItem) =>
    startDelete(async () => {
      setDeleteError(null);
      const { ok } = await deleteItem(item.id);
      if (!ok) return setDeleteError("It couldn't be deleted. Try again in a minute.");
      setItems((old) => (old ?? []).filter((i) => i.id !== item.id));
      setMakes((old) => old.filter((m) => !(m.phase === "done" && m.item.id === item.id)));
      setProjects((old) => old && old.map((p) => withoutItem(p, item.id)));
      set((old) => ({ picture: old.picture?.id === item.id ? null : old.picture, references: old.references.filter((r) => r.key !== item.id) }));
      setDeleting(null);
      setOpen(null);
    });
  const closeViewer = useCallback(() => setOpen(null), []);
  /** Says how something came out, straight away, and puts it back if it couldn't be saved. */
  const rateThis = async (item: LibraryItem, rating: Rating | null) => {
    const put = (r: Rating | null | undefined) => setRatings((old) => old && { ...Object.fromEntries(Object.entries(old).filter(([id]) => id !== item.id)), ...(r && { [item.id]: r }) });
    const before = ratings?.[item.id];
    put(rating);
    const { ok } = await rateItem(item.id, rating).catch(() => ({ ok: false }));
    if (!ok) put(before);
    return ok;
  };

  // leaving before it has started would lose it; after that it's picked up again, if they come back in time
  const canLeave = running !== null;
  const busy = makes.some((m) => m.phase === "making" && (!canLeave || m.stage === "starting" || m.stage === "waking"));
  useEffect(() => {
    if (!busy) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [busy]);
  const tryThis = (request: string) => {
    set({ prompt: request, picture: null, references: [] });
    focusPrompt();
  };
  const bannerAction = (a: BannerAction) => {
    if (a === "library") return go("library");
    if (a === "video") set({ kind: "video" });
    focusPrompt();
  };
  const onTwoK = twoK ? askTwoK : undefined;
  const rating = ratings ? { ratings, onRate: rateThis } : undefined;

  return (
    <>
      <Shell
        viewer={viewer}
        waiting={waiting}
        projects={projects !== undefined}
        gpu={gpuNow}
        here={page}
        onPage={go}
        query={query}
        onQuery={(q) => {
          setQuery(q);
          setPage("explore");
        }}
        searchRef={search}
        mainRef={main}
        floating={
          <Composer
            s={s}
            set={set}
            onSend={send}
            closed={why}
            cost={cost}
            projects={projects ?? undefined}
            pictures={items?.filter((i) => i.kind === "image")}
            onNewProject={() => setCreating(true)}
          />
        }
      >
        {page === "explore" && <Explore query={query} onTry={tryThis} onAction={bannerAction} />}
        {page === "create" && (
          <Create
            makes={makes}
            pickingUp={pickingUp}
            canLeave={canLeave}
            projects={projects ?? undefined}
            onRetry={retry}
            onOpen={setOpen}
            onDelete={remove}
            onTwoK={onTwoK}
            onVideo={videoFrom}
            onRefer={refer}
            rating={rating}
          />
        )}
        {page === "projects" && projects !== undefined && (
          <Projects
            projects={projects}
            items={items ?? []}
            view={projectView}
            onView={setProjectView}
            onNew={() => setCreating(true)}
            onSaved={projectSaved}
            onPictured={pictured}
            onDeleted={projectDeleted}
            onMake={(kind) => {
              set({ kind, picture: null });
              focusPrompt();
            }}
            onOpen={setOpen}
            onKept={(project, r) => setKept(project, (old) => [...old.filter((o) => o.id !== r.id), r])}
            onDropped={(project, r) => {
              setKept(project, (old) => old.filter((o) => o.id !== r.id));
              // one that was only kept there can't be used any more
              if (!r.item) set((old) => ({ references: old.references.filter((o) => o.key !== r.id) }));
            }}
            using={s.references.map((r) => r.key)}
            room={s.references.length < MAX_REFERENCES}
            onUse={useReference}
          />
        )}
        {page === "library" && <Library items={items} projects={projects ?? undefined} used={used} limit={library?.limit ?? 0} onOpen={setOpen} />}
        {page === "benchmark" && <Benchmark data={bench} />}
      </Shell>
      {open && <Viewer item={open} projects={projects ?? undefined} onClose={closeViewer} onDelete={remove} onTwoK={onTwoK} onVideo={videoFrom} onRefer={refer} rating={rating} />}
      {creating && (
        <NewProject
          onClose={() => setCreating(false)}
          onSaved={(p) => {
            projectSaved(p);
            setProjectView({ at: "one", id: p.id });
            setPage("projects");
          }}
        />
      )}
      <AskDelete item={deleting} onCancel={() => setDeleting(null)} onDelete={reallyRemove} busy={deletingNow} error={deleteError} />
      <Ask
        open={!!twoKAsk}
        onCancel={() => setTwoKAsk(null)}
        icon={twoKAsk?.say === "confirm" ? <Sparkles className="size-5" /> : <Clock className="size-5" />}
        title={twoKAsk?.say === "confirm" ? "Make this video 2K?" : "Not enough GPU time for 2K"}
        description={
          twoKAsk?.say === "share"
            ? `2K uses about ${needs?.twoK} min of GPU time, more than your share of ${gpuNow?.share?.of} min a day.`
            : twoKAsk?.say === "time"
              ? `It uses about ${needs?.twoK} min, and there isn't that much left today. It fills up again ${gpuNow?.back}.`
              : `It's redrawn at 2560×1440, which uses ${needs?.twoK ? `about ${needs.twoK} min` : "a lot"} of today's GPU time and can take 15 minutes or more. The 2K version is saved beside this one.`
        }
        action={twoKAsk?.say === "confirm" ? "Make it 2K" : undefined}
        onAction={() => {
          if (twoKAsk) makeTwoK(twoKAsk.item);
          setTwoKAsk(null);
        }}
        cancel={twoKAsk?.say === "confirm" ? "Cancel" : "OK"}
      />
      {!agreedNow && <Agree onAgreed={() => setAgreed(true)} />}
    </>
  );
}
