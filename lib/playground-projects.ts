// Odyssey Playground's projects: characters, a setting and a look that stay the same in everything made in
// one. What a project can hold is here, for the page (components/playground/projects.tsx), the server
// (lib/server/projects.ts) and what's sent to Odyssey Pro. The database (supabase/migrations/
// …_playground_projects.sql) and the Space (spaces/odyssey-pro/odyssey_pro/agent.py) check the same limits:
// change them together.

export const PROJECT_LIMITS = { projects: 10, characters: 6, name: 60, setting: 600, look: 300, characterName: 60, description: 400 } as const;

/** how long a description in the prompt bar can be */
export const MAX_PROMPT = 1000;

export type Character = { name: string; description: string };
export type ProjectDraft = { name: string; setting: string; look: string; characters: Character[] };
export type Project = ProjectDraft & { id: string };

const text = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** A project as someone wrote it, tidied, or what's wrong with it. Characters left completely empty are
 *  dropped; one with only a name or only a description is asked about. */
export function tidyProject(value: unknown): { draft: ProjectDraft } | { error: string } {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const L = PROJECT_LIMITS;
  const draft: ProjectDraft = {
    name: text(v.name),
    setting: text(v.setting),
    look: text(v.look),
    characters: (Array.isArray(v.characters) ? v.characters.slice(0, 50) : [])
      .map((c) => ({ name: text((c as Character | null)?.name), description: text((c as Character | null)?.description) }))
      .filter((c) => c.name || c.description),
  };
  if (!draft.name) return { error: "Give the project a name." };
  if (draft.name.length > L.name) return { error: `Keep the name under ${L.name} characters.` };
  if (draft.setting.length > L.setting) return { error: `Keep the setting under ${L.setting} characters.` };
  if (draft.look.length > L.look) return { error: `Keep the look under ${L.look} characters.` };
  if (draft.characters.length > L.characters) return { error: `A project can have up to ${L.characters} characters.` };
  for (const c of draft.characters) {
    if (!c.name) return { error: "Give every character a name." };
    if (!c.description) return { error: `Describe ${c.name.slice(0, L.characterName)}, so they look the same each time.` };
    if (c.name.length > L.characterName) return { error: `Keep each character's name under ${L.characterName} characters.` };
    if (c.description.length > L.description) return { error: `Keep ${c.name}'s description under ${L.description} characters.` };
  }
  return { draft };
}

/** Whether a project says anything that would change what's made in it, beyond its name. */
export const saysSomething = (p: ProjectDraft) => !!(p.setting || p.look || p.characters.length);

/** The shape a video that starts from this picture comes out in (the Space works it out the same way). */
export const shapeOf = (width: number, height: number) => (width > height * 1.15 ? "landscape" : height > width * 1.15 ? "portrait" : "square");
