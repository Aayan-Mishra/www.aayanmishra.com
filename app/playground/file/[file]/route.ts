// GET /playground/file/<job>.<ext>: a file from the signed-in person's Library, read from their own
// folder in Supabase Storage (lib/server/library.ts). The folder comes from their checked session, never
// from the address, and it's read as them, so Supabase itself refuses anyone else's files too. Videos
// come in parts, as browsers ask for them. ?download=1 saves it instead of showing it, and for a picture
// ?full=1 gives its 16 MP original (or the copy, if the original wasn't kept). Each account may fetch only
// so many files a minute and an hour (lib/server/guard.ts), since each one is read from Supabase.

import { FILE_LIMITS } from "@/lib/server/guard";
import { fileName, pathFor } from "@/lib/server/library";
import { signedInSession } from "@/lib/server/playground-access";
import { limit } from "@/lib/server/rate-limit";
import { getFile } from "@/lib/server/storage";

const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });

export async function GET(req: Request, { params }: { params: Promise<{ file: string }> }) {
  const [{ file }, me] = await Promise.all([params, signedInSession()]);
  if (!me) return notFound();
  const found = pathFor(me.id, file);
  if (!found) return notFound();
  if (!(await limit("pg-file", me.id, FILE_LIMITS)))
    return new Response("Too many requests", { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "60" } });

  const url = new URL(req.url);
  const range = req.headers.get("range");
  let type: string = found.type;
  let res = found.full && url.searchParams.has("full") ? await getFile(found.full, me.token, range, req.signal) : null;
  if (res && res.ok) type = "image/webp";
  else res = await getFile(found.path, me.token, range, req.signal);
  if (!res) return new Response("Couldn't reach the Library", { status: 502, headers: { "Cache-Control": "no-store" } });
  // Supabase says 400 for a file that isn't there (or isn't yours)
  if (res.status === 404 || res.status === 400) return notFound();
  if (res.status === 416) return new Response(null, { status: 416, headers: { "Content-Range": res.headers.get("content-range") ?? "" } });
  if (!res.ok) return new Response("Couldn't reach the Library", { status: 502, headers: { "Cache-Control": "no-store" } });

  const headers = new Headers({
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    // only for this person's own browser; a file never changes once it's made
    "Cache-Control": "private, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `${url.searchParams.has("download") ? "attachment" : "inline"}; filename="odyssey-${fileName(file.slice(0, 32), type as typeof found.type)}"`,
  });
  for (const h of ["content-length", "content-range", "etag", "last-modified"]) {
    const v = res.headers.get(h);
    if (v) headers.set(h, v);
  }
  return new Response(res.body, { status: res.status, headers });
}
