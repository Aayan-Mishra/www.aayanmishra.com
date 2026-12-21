// Odyssey Playground's projects (lib/playground-projects.ts), kept in Supabase: supabase/migrations/
// …_playground_projects.sql. Everything here is done as the signed-in person: the database only shows them
// their own projects, and only its functions write, checking who's asking. Which project a thing in the
// Library was made in is a list of its own, so deleting a project leaves what was made in it.
// A project can also keep reference pictures to use again (…_playground_references.sql): Library pictures, or
// files of their own in the person's folder in Supabase Storage, <user id>/<file>-ref.jpg. Those reach the
// browser through app/playground/file/[file] like the Library's, but the admins' route doesn't open them.
// A character's picture is kept the same way, marked as one, and the character has its id.

import { randomBytes } from "node:crypto";
import { PROJECT_LIMITS, type Character, type KeptReference, type Project, type ProjectDraft } from "@/lib/playground-projects";
import { PROJECT_REFERENCES } from "@/lib/playground-references";
import { deleteFiles, putFile, readFile } from "./storage";
import { supabase } from "./supabase";

/** the database's answer when a table or a function hasn't been made yet */
const NOT_THERE = new Set(["42P01", "PGRST205", "PGRST202"]);
const warned = new Set<string>();
const warn = (what: string, file: string) => {
  if (warned.has(file)) return;
  warned.add(file);
  console.warn(`[projects] ${what} yet, so they aren't offered: run supabase/migrations/…_${file}.sql`);
};

const COLUMNS = "id, name, setting, look, characters";

/** a character's picture that no character has yet is left alone this long: it may be about to be saved */
const SPARE_MS = 10 * 60_000;

const refName = (file: string) => `${file}-ref.jpg`;
const refPath = (owner: string, file: string) => `${owner}/${refName(file)}`;

/** Where a kept reference's file name in a page address is, in `owner`'s folder; null if it isn't one. */
export function refPathFor(owner: string, name: string): { path: string; type: "image/jpeg" } | null {
  const m = /^([0-9a-f]{32})-ref\.jpg$/.exec(name);
  return m && /^[0-9a-f-]{36}$/.test(owner) ? { path: refPath(owner, m[1]), type: "image/jpeg" } : null;
}

type Row = { id: string; project_id: string; item_id: string | null; file: string | null; for_character: boolean };
const ROW = "id, project_id, item_id, file, for_character";
/** a row as the page knows it; a Library picture's `src` is the Library's to say */
const asKept = (r: Row): KeptReference => (r.item_id ? { id: r.id, src: "", item: r.item_id } : { id: r.id, src: `/playground/file/${refName(r.file!)}` });

/** Characters without the pictures that are gone, such as one deleted from the Library. */
const withPictures = (characters: Character[], pictures: KeptReference[]): Character[] =>
  characters.map(({ picture, ...c }) => (picture && pictures.some((p) => p.id === picture) ? { ...c, picture } : c));

/** Someone's projects, last changed first, and which one each thing in their Library is in. A kept reference
 *  that's a Library picture has no `src` yet: the Library knows it. */
export type Projects = { list: Project[]; placed: Record<string, string>; keeps: boolean };

/** The signed-in person's projects. Null until the projects' SQL has been run, so the Playground works
 *  without them; throws if they can't be read. */
export async function myProjects(): Promise<Projects | null> {
  const db = await supabase();
  const [projects, items, refs] = await Promise.all([
    db.from("playground_projects").select(`${COLUMNS}, created_at, updated_at`).order("updated_at", { ascending: false }),
    db.from("playground_project_items").select("item_id, project_id").limit(2000),
    db.from("playground_project_references").select(ROW).order("created_at", { ascending: true }),
  ]);
  const error = projects.error ?? items.error;
  if (error && NOT_THERE.has(error.code)) {
    warn("the projects' tables aren't there", "playground_projects");
    return null;
  }
  if (error) throw error;
  // projects still work if their references can't be read
  if (refs.error && NOT_THERE.has(refs.error.code)) warn("the table for projects' references isn't there", "playground_references");
  else if (refs.error) console.error("[projects] references:", refs.error.message);
  const kept = refs.error ? null : ((refs.data ?? []) as Row[]);
  const keptIn = (project: string, forCharacters: boolean) => (kept ?? []).filter((r) => r.project_id === project && r.for_character === forCharacters).map(asKept);
  return {
    keeps: !!kept,
    list: ((projects.data ?? []) as (Omit<Project, "created" | "updated"> & { created_at: string; updated_at: string })[]).map(({ created_at, updated_at, ...p }) => {
      const pictures = keptIn(p.id, true);
      return {
        ...p,
        characters: withPictures(p.characters, pictures),
        created: created_at,
        updated: updated_at,
        ...(kept && { references: keptIn(p.id, false), pictures }),
      };
    }),
    placed: Object.fromEntries(((items.data ?? []) as { item_id: string; project_id: string }[]).map((r) => [r.item_id, r.project_id])),
  };
}

/** One of the signed-in person's own projects with its characters' pictures, or null if it isn't theirs (or
 *  is gone). */
export async function myProject(id: string): Promise<(ProjectDraft & { id: string; pictures: KeptReference[] }) | null> {
  const db = await supabase();
  const [{ data, error }, refs] = await Promise.all([
    db.from("playground_projects").select(COLUMNS).eq("id", id).maybeSingle(),
    db.from("playground_project_references").select(ROW).eq("project_id", id),
  ]);
  if (error) throw error;
  if (refs.error && !NOT_THERE.has(refs.error.code)) throw refs.error;
  if (!data) return null;
  const pictures = ((refs.data ?? []) as Row[]).filter((r) => r.for_character).map(asKept);
  const p = data as ProjectDraft & { id: string };
  return { ...p, characters: withPictures(p.characters, pictures), pictures };
}

/** Makes a project, or changes the one with this `id`. Returns its id. */
export async function keepProject(id: string | null, p: ProjectDraft): Promise<{ id: string } | { error: string }> {
  const db = await supabase();
  const spare = id ? await sparePictures(id, p) : [];
  const { data, error } = await db.rpc("save_playground_project", { project: id, name: p.name, setting: p.setting, look: p.look, characters: p.characters });
  if (!error && typeof data === "string") {
    // it's saved either way; one that stays behind is tried again the next time
    await Promise.all(spare.map((r) => dropReference(r).catch((e) => console.error("[projects] a character's old picture:", (e as { message?: string })?.message ?? e))));
    return { id: data };
  }
  if (error?.hint === "too_many_projects") return { error: `You can have up to ${PROJECT_LIMITS.projects} projects. Delete one to make room.` };
  if (error?.code === "P0002") return { error: "That project is gone. It may have been deleted in another tab." };
  console.error("[projects] save:", error?.message ?? "no id");
  return { error: "It couldn't be saved. Try again in a minute." };
}

/** The characters' pictures a project won't need once it's saved as `next`: ones its characters have now and
 *  won't then, and ones that were stored a while ago and never saved. */
async function sparePictures(id: string, next: ProjectDraft): Promise<string[]> {
  const db = await supabase();
  const [refs, was] = await Promise.all([
    db.from("playground_project_references").select("id, for_character, created_at").eq("project_id", id),
    db.from("playground_projects").select("characters").eq("id", id).maybeSingle(),
  ]);
  if (refs.error || was.error) return [];
  const has = (list: Character[] | undefined, picture: string) => !!list?.some((c) => c.picture === picture);
  const now = (was.data as { characters: Character[] } | null)?.characters;
  return ((refs.data ?? []) as { id: string; for_character: boolean; created_at: string }[])
    .filter((r) => r.for_character && !has(next.characters, r.id) && (has(now, r.id) || Date.parse(r.created_at) < Date.now() - SPARE_MS))
    .map((r) => r.id);
}

/** Deletes one of the signed-in person's own projects, with the files of the references kept in it. What was
 *  made in it stays in their Library. */
export async function dropProject(owner: string, id: string): Promise<boolean> {
  const db = await supabase();
  const refs = await db.from("playground_project_references").select("file").eq("project_id", id);
  if (refs.error && !NOT_THERE.has(refs.error.code)) throw refs.error;
  const { data, error } = await db.rpc("delete_playground_project", { project: id });
  if (error) throw error;
  if (data !== true) return false;
  const files = ((refs.data ?? []) as { file: string | null }[]).flatMap((r) => (r.file ? [refPath(owner, r.file)] : []));
  if (!(await deleteFiles(files))) console.error(`[projects] couldn't delete ${files.length} reference files of ${id}`);
  return true;
}

/** Keeps a picture in one of the signed-in person's own projects: one from their Library, or a file, as a
 *  reference or for one of its characters. The database says it's theirs and there's room before the file is
 *  stored. */
export async function keepReference(owner: string, project: string, picture: { item: string } | { bytes: ArrayBuffer }, forCharacter = false): Promise<{ reference: KeptReference } | { error: string }> {
  const db = await supabase();
  const item = "item" in picture ? picture.item : null;
  const file = item ? null : randomBytes(16).toString("hex");
  const { data: id, error } = await db.rpc("add_playground_reference", { project, item, file, for_character: forCharacter });
  if (error || typeof id !== "string") {
    if (error?.hint === "too_many_references" && !forCharacter) return { error: `A project keeps up to ${PROJECT_REFERENCES} references. Take one out to make room.` };
    if (error?.code === "P0002") return { error: item ? "That picture or project couldn't be found." : "That project couldn't be found." };
    console.error("[projects] keep a reference:", error?.message ?? "no id");
    return { error: "It couldn't be added. Try again in a minute." };
  }
  if ("bytes" in picture && !(await putFile(refPath(owner, file!), new Uint8Array(picture.bytes), "image/jpeg"))) {
    await db.rpc("remove_playground_reference", { reference: id });
    return { error: "It couldn't be added. Try again in a minute." };
  }
  return { reference: item ? { id, src: "", item } : { id, src: `/playground/file/${refName(file!)}` } };
}

/** Takes one of the signed-in person's own references out of its project, and deletes its file if it had one
 *  (a Library picture stays in the Library). False if it wasn't theirs, or was already gone. */
export async function dropReference(id: string): Promise<boolean> {
  const db = await supabase();
  const { data, error } = await db.rpc("remove_playground_reference", { reference: id });
  if (error) throw error;
  const rows = (data ?? []) as { ref_owner: string; ref_file: string | null }[];
  if (!(await deleteFiles(rows.flatMap((r) => (r.ref_file ? [refPath(r.ref_owner, r.ref_file)] : []))))) console.error(`[projects] couldn't delete the file of reference ${id}`);
  return rows.length > 0;
}

/** The file of a reference the signed-in person keeps in one of their projects, to make something with. Null
 *  if it isn't theirs, or can't be read. */
export async function myReference(owner: string, id: string): Promise<{ bytes: ArrayBuffer; type: string } | null> {
  const db = await supabase();
  const { data, error } = await db.from("playground_project_references").select("file").eq("id", id).maybeSingle();
  const file = (data as { file: string | null } | null)?.file;
  if (error || !file) return null;
  const bytes = await readFile(refPath(owner, file));
  return bytes && { bytes, type: "image/jpeg" };
}

/** Puts something in the signed-in person's Library in one of their projects. False if it couldn't be:
 *  it's still in the Library, just not in the project. */
export async function place(item: string, project: string): Promise<boolean> {
  try {
    const db = await supabase();
    const { data, error } = await db.rpc("place_playground_item", { item, project });
    if (error) throw error;
    return data === true;
  } catch (e) {
    console.error("[projects] place:", e instanceof Error ? e.message : (e as { message?: string })?.message ?? e);
    return false;
  }
}

/** The project something in the signed-in person's Library is in, if it's in one. */
export async function projectOf(item: string): Promise<string | null> {
  const db = await supabase();
  const { data, error } = await db.from("playground_project_items").select("project_id").eq("item_id", item).maybeSingle();
  return error ? null : ((data as { project_id: string } | null)?.project_id ?? null);
}

/** Admins: deletes `person`'s projects and the references kept in them, when their access ends. */
export async function forgetProjects(person: string) {
  const db = await supabase();
  const refs = await db.rpc("forget_playground_references", { person });
  if (refs.error && !NOT_THERE.has(refs.error.code)) throw refs.error;
  const files = ((refs.data ?? []) as { ref_file: string | null }[]).flatMap((r) => (r.ref_file ? [refPath(person, r.ref_file)] : []));
  if (!(await deleteFiles(files))) console.error(`[projects] couldn't delete ${files.length} reference files for ${person}`);
  const { error } = await db.rpc("forget_playground_projects", { person });
  if (error && !NOT_THERE.has(error.code)) throw error;
}
