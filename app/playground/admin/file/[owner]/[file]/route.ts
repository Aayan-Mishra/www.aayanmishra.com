// GET /playground/admin/file/<user id>/<job>.<ext>: a file from anyone's Library, for admins, so the Logs
// page (app/playground/admin/logs) can show what was made. Anyone else gets a 404. It's read as the
// signed-in admin, and Supabase lets only admins read other people's folders
// (supabase/migrations/…_playground_logs.sql), so it's checked twice. Admins share the same file limits
// as everyone (lib/server/guard.ts).

import { FILE_LIMITS } from "@/lib/server/guard";
import { pathFor } from "@/lib/server/library";
import { libraryFile, notFound, tooMany } from "@/lib/server/library-file";
import { isAdmin, signedInSession } from "@/lib/server/playground-access";
import { limit } from "@/lib/server/rate-limit";

export async function GET(req: Request, { params }: { params: Promise<{ owner: string; file: string }> }) {
  const [{ owner, file }, me, admin] = await Promise.all([params, signedInSession(), isAdmin()]);
  if (!me || !admin) return notFound();
  const found = pathFor(owner, file);
  if (!found) return notFound();
  if (!(await limit("pg-file", me.id, FILE_LIMITS))) return tooMany();
  return libraryFile(req, found, me.token, file);
}
