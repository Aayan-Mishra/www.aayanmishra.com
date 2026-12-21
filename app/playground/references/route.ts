// POST /playground/references: keeps a reference picture in one of your own projects, to use again in what
// you make in it (lib/server/projects.ts). One at a time, as a form: "project", its id, and either "reference",
// a picture from your device as the page redraws it (components/playground/references.tsx), or "item", the id
// of one of your Library pictures. With "for" set to "character" it's for one of the project's characters, who
// is then saved with its id (saveProject in app/playground/actions.ts).  -> { reference } | { error }
// Making something with one that's kept is POST /playground/make.

import { REFERENCE_LIMITS } from "@/lib/server/guard";
import { getAccess } from "@/lib/server/playground-access";
import { keepReference } from "@/lib/server/projects";
import { limit } from "@/lib/server/rate-limit";
import { checkUpload, isForm } from "@/lib/server/references";
import { sameOrigin } from "@/lib/server/request";
import { storageReady } from "@/lib/server/storage";
import { REFERENCE_MAX_BYTES } from "@/lib/playground-references";

export const maxDuration = 60;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return json({ error: "Not allowed." }, 403);
  const access = await getAccess();
  if (access.state !== "in") return json({ error: "Sign in to the Playground again." }, 401);
  if (!access.agreed) return json({ error: "Accept the Privacy Policy, Terms and Testing Policy first." }, 403);
  if (!isForm(req)) return json({ error: "Bad request." }, 400);
  if (Number(req.headers.get("content-length") ?? 0) > REFERENCE_MAX_BYTES + 16 * 1024) return json({ error: "That picture is too big. Try another." }, 413);
  if (!storageReady()) return json({ error: "Pictures can't be kept right now." }, 503);
  if (!(await limit("pg-ref", access.userId, REFERENCE_LIMITS))) return json({ error: "That's a lot of pictures at once. Try again in a minute." }, 429);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: "Bad request." }, 400);
  }
  const project = form.get("project");
  const item = form.get("item");
  const file = form.get("reference");
  const forCharacter = form.get("for") === "character";
  if (typeof project !== "string" || !UUID.test(project)) return json({ error: "Bad request." }, 400);
  if (typeof item === "string" && UUID.test(item) && !file) return reply(await keepReference(access.userId, project, { item }, forCharacter));
  if (!file || typeof file === "string" || item) return json({ error: "Bad request." }, 400);
  const upload = await checkUpload(file);
  if ("error" in upload) return json(upload, 400);
  return reply(await keepReference(access.userId, project, upload, forCharacter));
}

const reply = (kept: Awaited<ReturnType<typeof keepReference>>) => json(kept, "error" in kept ? 400 : 200);
