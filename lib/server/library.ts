// Odyssey Playground's Library: everything each person has made, kept until they delete it.
//  - The list is a table in Supabase (supabase/migrations/…_playground_library.sql). People can only
//    read their own rows, and only its functions write, checking who's asking.
//  - The files are in Supabase Storage (lib/server/storage.ts), in a private folder for each person:
//    <user id>/<job>.<ext>. A picture shows its 2048 px copy and keeps its 16 MP original beside it,
//    <job>-full.webp, for downloading. Only this server can write there, so nobody can store a file of
//    their own.
//  - Files reach the browser through app/playground/file/[file], which reads only from the folder of
//    whoever is signed in, as them.

import { fetchFull, type Made } from "./odyssey";
import { deleteFiles, putFile, readFile } from "./storage";
import { supabase } from "./supabase";

/** How much each person's Library holds. The database checks it too: change both together. */
export const LIBRARY_LIMIT_BYTES = 200 * 1024 * 1024;

const TYPES = { "image/webp": "webp", "image/png": "png", "image/jpeg": "jpg", "video/mp4": "mp4" } as const;
export type FileType = keyof typeof TYPES;

export type LibraryItem = {
  id: string;
  kind: "image" | "video";
  prompt: string;
  width: number;
  height: number;
  seconds: number;
  bytes: number;
  madeAt: string;
  /** where the page loads it from: this site, never Supabase itself */
  src: string;
  /** where it downloads from: a picture's 16 MP original, if it was kept */
  download: string;
  /** the project it was made in (lib/server/projects.ts), if it's in one */
  project?: string;
};

type Row = { id: string; job: string; kind: "image" | "video"; type: FileType; prompt: string; width: number; height: number; seconds: number; bytes: number; made_at: string };

export const fileName = (job: string, type: FileType) => `${job}.${TYPES[type]}`;
const pathOf = (owner: string, job: string, type: FileType) => `${owner}/${fileName(job, type)}`;
/** a picture's 16 MP original, beside its copy */
const fullPathOf = (owner: string, job: string) => `${owner}/${job}-full.webp`;
/** everything stored for one thing */
const pathsOf = (owner: string, job: string, type: FileType) => [pathOf(owner, job, type), ...(type.startsWith("image/") ? [fullPathOf(owner, job)] : [])];

/** Where a file name in a page address is, in `owner`'s folder, and for a picture where its original
 *  is; null if it isn't one of ours. */
export function pathFor(owner: string, file: string): { path: string; type: FileType; full?: string } | null {
  const m = /^([0-9a-f]{32})\.(webp|png|jpg|mp4)$/.exec(file);
  if (!m || !/^[0-9a-f-]{36}$/.test(owner)) return null;
  const type = (Object.keys(TYPES) as FileType[]).find((t) => TYPES[t] === m[2])!;
  return { path: pathOf(owner, m[1], type), type, ...(type.startsWith("image/") && { full: fullPathOf(owner, m[1]) }) };
}

const itemOf = (r: Row): LibraryItem => ({
  id: r.id,
  kind: r.kind,
  prompt: r.prompt,
  width: r.width,
  height: r.height,
  seconds: r.seconds,
  bytes: r.bytes,
  madeAt: r.made_at,
  src: `/playground/file/${fileName(r.job, r.type)}`,
  download: `/playground/file/${fileName(r.job, r.type)}?download=1${r.kind === "image" ? "&full=1" : ""}`,
});

/** The signed-in person's Library, newest first. */
export async function myLibrary(): Promise<LibraryItem[]> {
  const db = await supabase();
  const { data, error } = await db
    .from("playground_items")
    .select("id, job, kind, type, prompt, width, height, seconds, bytes, made_at")
    .order("made_at", { ascending: false })
    .limit(2000);
  if (error) throw error;
  return ((data ?? []) as Row[]).map(itemOf);
}

/** What job `job` saved to the signed-in person's Library, if it's there already. */
export async function savedItem(job: string): Promise<LibraryItem | null> {
  const db = await supabase();
  const { data, error } = await db
    .from("playground_items")
    .select("id, job, kind, type, prompt, width, height, seconds, bytes, made_at")
    .eq("job", job)
    .maybeSingle();
  if (error) throw error;
  return data ? itemOf(data as Row) : null;
}

/** How much of the signed-in person's Library is used. */
export async function libraryUsed() {
  const db = await supabase();
  const { data, error } = await db.from("playground_items").select("bytes").limit(5000);
  if (error) throw error;
  return (data ?? []).reduce((n, r) => n + (r as { bytes: number }).bytes, 0);
}

/** Odyssey Pro's pictures and videos arrive as data URLs. */
function decode(src: string): { bytes: Buffer; type: FileType } | null {
  const m = /^data:(image\/webp|image\/png|image\/jpeg|video\/mp4);base64,([A-Za-z0-9+/]+={0,2})$/.exec(src);
  if (!m) return null;
  const bytes = Buffer.from(m[2], "base64");
  return bytes.length ? { bytes, type: m[1] as FileType } : null;
}

export type Saved = { item: LibraryItem } | { error: "full" | "failed" };

type Keep = { kind: "image" | "video"; type: FileType; bytes: Uint8Array; prompt: string; width: number; height: number; seconds: number };

/** Saves one thing to `owner`'s Library: the list first (which checks they're let in and have room),
 *  then its file, and for a picture its original. If the file can't be stored, the list forgets it
 *  again; a missing original only means the download is the copy. */
async function keep(owner: string, job: string, k: Keep, full?: Uint8Array): Promise<Saved> {
  if (!k.bytes.length || k.type.startsWith("video") !== (k.kind === "video")) return { error: "failed" };
  const db = await supabase();
  const { data: id, error } = await db.rpc("save_playground_item", {
    job,
    kind: k.kind,
    type: k.type,
    prompt: k.prompt,
    width: Math.round(k.width) || 0,
    height: Math.round(k.height) || 0,
    seconds: k.seconds || 0,
    bytes: k.bytes.length + (full?.length ?? 0),
  });
  if (error || typeof id !== "string") {
    if (error?.hint === "library_full") return { error: "full" };
    // another of their pages saved the same thing at the same moment
    const there = error?.code === "23505" ? await savedItem(job).catch(() => null) : null;
    if (there) return { item: there };
    console.error("[library] save:", error?.message ?? "no id");
    return { error: "failed" };
  }
  if (!(await putFile(pathOf(owner, job, k.type), k.bytes, k.type))) {
    await db.rpc("delete_playground_item", { item: id });
    return { error: "failed" };
  }
  if (full && !(await putFile(fullPathOf(owner, job), full, "image/webp"))) console.error(`[library] couldn't keep the original for ${job}`);
  const row: Row = { id, job, kind: k.kind, type: k.type, prompt: k.prompt, width: k.width, height: k.height, seconds: k.seconds, bytes: k.bytes.length + (full?.length ?? 0), made_at: new Date().toISOString() };
  return { item: itemOf(row) };
}

/** Saves what Odyssey Pro job `job` made to `owner`'s Library, with a picture's 16 MP original. */
export async function saveMade(owner: string, job: string, made: Made, signal: AbortSignal): Promise<Saved> {
  const file = decode(made.src);
  if (!file) return { error: "failed" };
  const full = made.kind === "image" && made.full ? await fetchFull(made.full, signal) : null;
  return keep(
    owner,
    job,
    { kind: made.kind, type: file.type, bytes: file.bytes, prompt: made.prompt, width: made.width, height: made.height, seconds: made.seconds },
    full ? new Uint8Array(full) : undefined,
  );
}

/** Saves a video redrawn at 2K (upscale job `job`) to `owner`'s Library, beside the one it came from. */
export async function save2K(owner: string, job: string, clip: ArrayBuffer, from: { prompt: string; width: number; height: number; seconds: number }): Promise<Saved> {
  return keep(owner, job, { kind: "video", type: "video/mp4", bytes: new Uint8Array(clip), ...from });
}

/** One of the signed-in person's own videos, and its file, to redraw at 2K. Null if it isn't theirs,
 *  isn't a video, or can't be read. */
export async function myVideo(owner: string, id: string): Promise<{ bytes: ArrayBuffer; prompt: string; width: number; height: number; seconds: number } | null> {
  const db = await supabase();
  const { data, error } = await db.from("playground_items").select("job, kind, type, prompt, width, height, seconds").eq("id", id).maybeSingle();
  const r = data as Pick<Row, "job" | "kind" | "type" | "prompt" | "width" | "height" | "seconds"> | null;
  if (error || !r || r.kind !== "video") return null;
  const bytes = await readFile(pathOf(owner, r.job, r.type));
  return bytes && { bytes, prompt: r.prompt, width: r.width, height: r.height, seconds: r.seconds };
}

/** One of the signed-in person's own pictures (its 2048 px copy), for a video to start from. Null if it
 *  isn't theirs, isn't a picture, or can't be read. */
export async function myPicture(owner: string, id: string): Promise<{ bytes: ArrayBuffer; type: FileType; name: string } | null> {
  const db = await supabase();
  const { data, error } = await db.from("playground_items").select("job, kind, type").eq("id", id).maybeSingle();
  const r = data as Pick<Row, "job" | "kind" | "type"> | null;
  if (error || !r || r.kind !== "image") return null;
  const bytes = await readFile(pathOf(owner, r.job, r.type));
  return bytes && { bytes, type: r.type, name: `picture.${TYPES[r.type]}` };
}

/** Deletes one of the signed-in person's own things: from the list, then its file. Returns the job that
 *  made it, or null if it wasn't theirs (or was already gone). */
export async function deleteMine(id: string): Promise<string | null> {
  const db = await supabase();
  const { data, error } = await db.rpc("delete_playground_item", { item: id });
  if (error) throw error;
  const rows = (data ?? []) as { item_owner: string; item_job: string; item_type: FileType }[];
  if (rows.length && !(await deleteFiles(rows.flatMap((r) => pathsOf(r.item_owner, r.item_job, r.item_type)))))
    console.error(`[library] couldn't delete the file for ${id}`);
  return rows[0]?.item_job ?? null;
}

/** Admins: empties `person`'s Library, list and files, when their access ends. */
export async function forgetLibrary(person: string) {
  const db = await supabase();
  const { data, error } = await db.rpc("forget_playground_items", { person });
  if (error) throw error;
  const rows = (data ?? []) as { item_job: string; item_type: FileType }[];
  // Supabase deletes up to 1,000 files at a time
  const paths = rows.flatMap((r) => pathsOf(person, r.item_job, r.item_type));
  for (let i = 0; i < paths.length; i += 1000) {
    const batch = paths.slice(i, i + 1000);
    if (!(await deleteFiles(batch))) console.error(`[library] couldn't delete ${batch.length} files for ${person}`);
  }
}
