// Odyssey Playground's projects (lib/playground-projects.ts), kept in Supabase: supabase/migrations/
// …_playground_projects.sql. Everything here is done as the signed-in person: the database only shows them
// their own projects, and only its functions write, checking who's asking. Which project a thing in the
// Library was made in is a list of its own, so deleting a project leaves what was made in it.

import { PROJECT_LIMITS, type Project, type ProjectDraft } from "@/lib/playground-projects";
import { supabase } from "./supabase";

/** the database's answer when a table or a function hasn't been made yet */
const NOT_THERE = new Set(["42P01", "PGRST205", "PGRST202"]);
let warned = false;

const COLUMNS = "id, name, setting, look, characters";

/** Someone's projects, last changed first, and which one each thing in their Library is in. */
export type Projects = { list: Project[]; placed: Record<string, string> };

/** The signed-in person's projects. Null until the projects' SQL has been run, so the Playground works
 *  without them; throws if they can't be read. */
export async function myProjects(): Promise<Projects | null> {
  const db = await supabase();
  const [projects, items] = await Promise.all([
    db.from("playground_projects").select(COLUMNS).order("updated_at", { ascending: false }),
    db.from("playground_project_items").select("item_id, project_id").limit(2000),
  ]);
  const error = projects.error ?? items.error;
  if (error && NOT_THERE.has(error.code)) {
    if (!warned) {
      warned = true;
      console.warn("[projects] the projects' tables aren't there yet, so projects aren't offered: run supabase/migrations/…_playground_projects.sql");
    }
    return null;
  }
  if (error) throw error;
  return {
    list: (projects.data ?? []) as Project[],
    placed: Object.fromEntries(((items.data ?? []) as { item_id: string; project_id: string }[]).map((r) => [r.item_id, r.project_id])),
  };
}

/** One of the signed-in person's own projects, or null if it isn't theirs (or is gone). */
export async function myProject(id: string): Promise<Project | null> {
  const db = await supabase();
  const { data, error } = await db.from("playground_projects").select(COLUMNS).eq("id", id).maybeSingle();
  if (error) throw error;
  return data as Project | null;
}

/** Makes a project, or changes the one with this `id`. Returns its id. */
export async function keepProject(id: string | null, p: ProjectDraft): Promise<{ id: string } | { error: string }> {
  const db = await supabase();
  const { data, error } = await db.rpc("save_playground_project", { project: id, name: p.name, setting: p.setting, look: p.look, characters: p.characters });
  if (!error && typeof data === "string") return { id: data };
  if (error?.hint === "too_many_projects") return { error: `You can have up to ${PROJECT_LIMITS.projects} projects. Delete one to make room.` };
  if (error?.code === "P0002") return { error: "That project is gone. It may have been deleted in another tab." };
  console.error("[projects] save:", error?.message ?? "no id");
  return { error: "It couldn't be saved. Try again in a minute." };
}

/** Deletes one of the signed-in person's own projects. What was made in it stays in their Library. */
export async function dropProject(id: string): Promise<boolean> {
  const db = await supabase();
  const { data, error } = await db.rpc("delete_playground_project", { project: id });
  if (error) throw error;
  return data === true;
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

/** Admins: deletes `person`'s projects, when their access ends. */
export async function forgetProjects(person: string) {
  const db = await supabase();
  const { error } = await db.rpc("forget_playground_projects", { person });
  if (error && !NOT_THERE.has(error.code)) throw error;
}
