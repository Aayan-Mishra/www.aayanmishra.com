"use client";

// Odyssey Playground: its own full-screen app, in the Playground's frame (./shell.tsx), with its pages and
// the prompt bar floating at the bottom. What you send is made with Odyssey Pro (./making.ts) and saved to
// your Library (lib/server/library.ts); videos there can be redrawn at 2K once that's switched on. Today's
// GPU time is checked every minute, and after anything starts or finishes. Until someone has accepted the
// policies (./agree.tsx), that's all they're asked to do. Deleting, and redrawing at 2K, ask first in the
// Playground's own dialogs (./ask.tsx).

import { Clock, Sparkles } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { deleteItem } from "@/app/playground/actions";
import type { LibraryItem } from "@/lib/server/library";
import type { Viewer as Person } from "@/lib/server/playground-access";
import { DEFAULT_MP } from "@/lib/picture-size";
import { shapeOf, type Project } from "@/lib/playground-projects";
import { Agree } from "./agree";
import { Ask, AskDelete } from "./ask";
import { Composer, type Settings } from "./composer";
import { Explore, type BannerAction } from "./explore";
import { run, type Make, type MakeState, type Start } from "./making";
import { newProject, Projects, unsaved, type ProjectView } from "./projects";
import { Shell, type GpuLeft, type Page } from "./shell";
import { Benchmark, Create, Library, Viewer } from "./views";

/** how often the GPU time left is checked while the page is open */
const GPU_CHECK_MS = 60_000;

export function Studio({
  viewer,
  waiting,
  library,
  projects: loaded,
  gpu,
  twoK,
  closed,
  start,
  agreed,
}: {
  viewer: Person;
  waiting: number;
  /** null if it couldn't be loaded */
  library: { items: LibraryItem[]; used: number; limit: number } | null;
  /** your projects; null if they couldn't be loaded, missing until they're set up */
  projects?: Project[] | null;
  gpu: GpuLeft;
  /** whether videos can be redrawn at 2K (ODYSSEY_QUALITY) */
  twoK: boolean;
  /** why nothing can be made right now, if that's so */
  closed?: string;
  /** the page to open on, and a search, from the address (?page=, ?q=), as other Playground pages link here */
  start?: { page?: Page; q?: string };
  /** whether they've accepted the policies as they are now */
  agreed: boolean;
}) {
  const [page, setPage] = useState<Page>(start?.q || (start?.page === "projects" && loaded === undefined) ? "explore" : (start?.page ?? "explore"));
  const [query, setQuery] = useState(start?.q ?? "");
  const [s, setS] = useState<Settings>({ prompt: "", kind: "auto", aspect: "auto", megapixels: DEFAULT_MP, project: null, picture: null });
  const set = (patch: Partial<Settings>) => setS((old) => ({ ...old, ...patch }));
  const [items, setItems] = useState(library?.items ?? null);
  const [used, setUsed] = useState(library?.used ?? 0);
  const [projects, setProjects] = useState(loaded);
  const [projectView, setProjectView] = useState<ProjectView>({ at: "list" });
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

  const go = (p: Page) => {
    // choosing Projects again goes back to the list, unless you're writing one
    if (p === "projects" && page === "projects" && projectView.at === "one") setProjectView({ at: "list" });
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

  /** Starts it, showing each step in Create, and adds it to the Library when it's saved. */
  const begin = (what: Start, shown: Pick<Make, "prompt" | "kind" | "aspect" | "megapixels" | "from" | "picture" | "project">, key: string = crypto.randomUUID()) => {
    const base = { key, ...shown, started: Date.now() };
    const show = (state: MakeState) => setMakes((old) => old.map((m) => (m.key === key ? { ...base, ...state } : m)));
    setMakes((old) => [{ ...base, phase: "making", stage: "starting" }, ...old.filter((m) => m.key !== key)]);
    let counted = false;
    void run(what, (state) => {
      show(state);
      // once it has started (or failed to), the GPU time left has changed
      if (!counted || state.phase !== "making") {
        counted = true;
        void checkGpu();
      }
      if (state.phase === "done") {
        setItems((old) => [state.item, ...(old ?? []).filter((i) => i.id !== state.item.id)]);
        setUsed((u) => u + state.item.bytes);
      }
    });
  };
  /** Starts something new, as it's described. */
  const make = ({ prompt, kind, aspect, megapixels = DEFAULT_MP, project, picture }: Pick<Make, "prompt" | "kind" | "aspect" | "megapixels" | "project" | "picture">, key?: string) =>
    begin(
      { action: "make", prompt, kind, aspect, megapixels, ...(project && { project }), ...(picture && { picture: picture.id }) },
      { prompt, kind, aspect, megapixels, project, picture },
      key,
    );
  const send = () => {
    const prompt = s.prompt.trim();
    if (!prompt || why) return;
    const { megapixels, picture } = s;
    // a project deleted since it was picked isn't sent
    const project = projects?.some((p) => p.id === s.project) ? s.project! : undefined;
    if (picture) make({ prompt, kind: "video", aspect: shapeOf(picture.width, picture.height), megapixels, project, picture });
    else make({ prompt, kind: s.kind, aspect: s.aspect, megapixels, project });
    set({ prompt: "", picture: null });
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
    if (!m) return;
    if (m.from) begin({ action: "2k", id: m.from }, { prompt: m.prompt, kind: m.kind, aspect: m.aspect, from: m.from }, key);
    else make(m, key);
  };
  /** Puts a picture in the prompt bar for a video to start from, in the project it's in. */
  const videoFrom = (item: LibraryItem) => {
    setOpen(null);
    set({ picture: item, ...(item.project && { project: item.project }) });
    focusPrompt();
  };
  const useProject = (id: string) => {
    set({ project: id });
    focusPrompt();
  };
  const projectSaved = (p: Project) => {
    // one you've just made is the one you're about to use
    if (!projects?.some((old) => old.id === p.id)) set({ project: p.id });
    setProjects((old) => [p, ...(old ?? []).filter((x) => x.id !== p.id)]);
  };
  const projectDeleted = (id: string) => {
    setProjects((old) => (old ?? []).filter((p) => p.id !== id));
    setItems((old) => old && old.map((i) => (i.project === id ? { ...i, project: undefined } : i)));
    if (s.project === id) set({ project: null });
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
      setUsed((u) => Math.max(0, u - item.bytes));
      setMakes((old) => old.filter((m) => !(m.phase === "done" && m.item.id === item.id)));
      if (s.picture?.id === item.id) set({ picture: null });
      setDeleting(null);
      setOpen(null);
    });
  const closeViewer = useCallback(() => setOpen(null), []);

  // leaving mid-way would lose it: it's only saved when this page checks in and finds it done. So would
  // leaving a project that's been written and not saved.
  const busy = makes.some((m) => m.phase === "making") || unsaved(projectView, projects ?? []);
  useEffect(() => {
    if (!busy) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [busy]);
  const tryThis = (request: string) => {
    set({ prompt: request, picture: null });
    focusPrompt();
  };
  const bannerAction = (a: BannerAction) => {
    if (a === "library") return go("library");
    if (a === "video") set({ kind: "video" });
    focusPrompt();
  };
  const onTwoK = twoK ? askTwoK : undefined;
  // the prompt bar would cover the form for writing a project
  const writing = page === "projects" && projectView.at === "edit";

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
          !writing && (
            <Composer
              s={s}
              set={set}
              onSend={send}
              closed={why}
              cost={cost}
              projects={projects ?? undefined}
              onNewProject={() => {
                if (projectView.at !== "edit") setProjectView(newProject());
                go("projects");
              }}
            />
          )
        }
      >
        {page === "explore" && <Explore query={query} onTry={tryThis} onAction={bannerAction} />}
        {page === "create" && <Create makes={makes} projects={projects ?? undefined} onRetry={retry} onOpen={setOpen} onDelete={remove} onTwoK={onTwoK} onVideo={videoFrom} />}
        {page === "projects" && projects !== undefined && (
          <Projects
            projects={projects}
            items={items ?? []}
            view={projectView}
            onView={(v) => {
              setProjectView(v);
              if (v.at !== projectView.at) main.current?.scrollTo({ top: 0 });
            }}
            onSaved={projectSaved}
            onDeleted={projectDeleted}
            onUse={useProject}
            onOpen={setOpen}
          />
        )}
        {page === "library" && <Library items={items} projects={projects ?? undefined} used={used} limit={library?.limit ?? 0} onOpen={setOpen} />}
        {page === "benchmark" && <Benchmark />}
      </Shell>
      {open && <Viewer item={open} projects={projects ?? undefined} onClose={closeViewer} onDelete={remove} onTwoK={onTwoK} onVideo={videoFrom} />}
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
