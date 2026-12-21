// Odyssey Playground's projects: characters, a setting and a look that stay the same in everything made in
// one. What a project can hold is here, for the page (components/playground/projects.tsx), the server
// (lib/server/projects.ts) and what's sent to Odyssey Pro. The database (supabase/migrations/
// …_playground_projects.sql) and the Space (spaces/odyssey-pro/odyssey_pro/agent.py) check the same limits:
// change them together.

export const PROJECT_LIMITS = { projects: 10, characters: 6, name: 60, setting: 600, look: 300, characterName: 60, description: 400 } as const;

/** how long a description in the prompt bar can be */
export const MAX_PROMPT = 1000;

/** `picture` is the id of one kept in the project that shows them (KeptReference). It goes with what's made
 *  whenever they're named. */
export type Character = { name: string; description: string; picture?: string };
export type ProjectDraft = { name: string; setting: string; look: string; characters: Character[] };
/** A picture kept in a project to use again: a file of its own, or (`item`) one of your Library pictures. */
export type KeptReference = { id: string; src: string; item?: string };
/** `references`, and `pictures` (its characters'), are missing until those are set up
 *  (supabase/migrations/…_playground_references.sql) */
export type Project = ProjectDraft & { id: string; created: string; updated: string; references?: KeptReference[]; pictures?: KeptReference[] };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const text = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

/** A project as someone wrote it, tidied, or what's wrong with it. Characters left completely empty are
 *  dropped; one without a name, or with neither a description nor a picture, is asked about. */
export function tidyProject(value: unknown): { draft: ProjectDraft } | { error: string } {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const L = PROJECT_LIMITS;
  const draft: ProjectDraft = {
    name: text(v.name),
    setting: text(v.setting),
    look: text(v.look),
    characters: (Array.isArray(v.characters) ? v.characters.slice(0, 50) : [])
      .map((value) => {
        const c = (value ?? {}) as Partial<Character>;
        return { name: text(c.name), description: text(c.description), ...(typeof c.picture === "string" && UUID.test(c.picture) && { picture: c.picture }) };
      })
      .filter((c: Character) => c.name || c.description || c.picture),
  };
  if (!draft.name) return { error: "Give the project a name." };
  if (draft.name.length > L.name) return { error: `Keep the name under ${L.name} characters.` };
  if (draft.setting.length > L.setting) return { error: `Keep the setting under ${L.setting} characters.` };
  if (draft.look.length > L.look) return { error: `Keep the look under ${L.look} characters.` };
  if (draft.characters.length > L.characters) return { error: `A project can have up to ${L.characters} characters.` };
  for (const c of draft.characters) {
    if (!c.name) return { error: "Give every character a name." };
    if (!c.description && !c.picture) return { error: `Describe ${c.name.slice(0, L.characterName)} or give them a picture, so they look the same each time.` };
    if (c.name.length > L.characterName) return { error: `Keep each character's name under ${L.characterName} characters.` };
    if (c.description.length > L.description) return { error: `Keep ${c.name}'s description under ${L.description} characters.` };
  }
  return { draft };
}

/** Whether a project says anything that would change what's made in it, beyond its name. */
export const saysSomething = (p: ProjectDraft) => !!(p.setting || p.look || p.characters.length);

const words = (t: string): string[] => t.match(/[\p{L}\p{N}]+/gu) ?? [];
/** scripts written without spaces between words */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/** The characters with a picture that a request names, whose pictures go with it. Their whole name counts
 *  however it's typed, and so does one capitalised part of it, like "Tom" for "Old Tom". The prompt bar shows
 *  who this finds, and the server (app/playground/make) goes by the same rule. */
export function castIn(prompt: string, characters: Character[]): Character[] {
  const said = words(prompt);
  const line = ` ${said.join(" ").toLowerCase()} `;
  return characters.filter(({ name, picture }) => {
    const parts = words(name);
    if (!picture || !parts.length) return false;
    if (UNSPACED.test(name)) return prompt.includes(name);
    return line.includes(` ${parts.join(" ").toLowerCase()} `) || parts.some((p) => p.length > 2 && /^\p{Lu}/u.test(p) && said.includes(p));
  });
}

/** The shape a video that starts from this picture comes out in (the Space works it out the same way). */
export const shapeOf = (width: number, height: number) => (width > height * 1.15 ? "landscape" : height > width * 1.15 ? "portrait" : "square");
