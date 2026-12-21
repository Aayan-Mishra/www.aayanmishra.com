// GET /playground/file/<job>.<ext>: a file from the signed-in person's Library, or a reference picture kept in
// one of their projects (<file>-ref.jpg, lib/server/projects.ts), read from their own
// folder in Supabase Storage (lib/server/library.ts). The folder comes from their checked session, never
// from the address, and it's read as them, so Supabase itself refuses anyone else's files too
// (lib/server/library-file.ts sends it). Each account may fetch only so many files a minute and an hour
// (lib/server/guard.ts), since each one is read from Supabase.

import { FILE_LIMITS } from "@/lib/server/guard";
import { pathFor } from "@/lib/server/library";
import { libraryFile, notFound, tooMany } from "@/lib/server/library-file";
import { signedInSession } from "@/lib/server/playground-access";
import { refPathFor } from "@/lib/server/projects";
import { limit } from "@/lib/server/rate-limit";

export async function GET(req: Request, { params }: { params: Promise<{ file: string }> }) {
  const [{ file }, me] = await Promise.all([params, signedInSession()]);
  if (!me) return notFound();
  const found = pathFor(me.id, file) ?? refPathFor(me.id, file);
  if (!found) return notFound();
  if (!(await limit("pg-file", me.id, FILE_LIMITS))) return tooMany();
  return libraryFile(req, found, me.token, file);
}
