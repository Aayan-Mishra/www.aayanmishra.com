// Sends a Library file to the browser (app/playground/file and, for admins, app/playground/admin/file):
// read from Supabase Storage as whoever is signed in, so Supabase itself decides whose files they may
// read. Videos come in parts, as browsers ask for them. ?download=1 saves it instead of showing it, and
// for a picture ?full=1 gives its 16 MP original (or the copy, if the original wasn't kept).

import { fileName, type FileType } from "./library";
import { getFile } from "./storage";

export const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
export const tooMany = () => new Response("Too many requests", { status: 429, headers: { "Cache-Control": "no-store", "Retry-After": "60" } });

export async function libraryFile(req: Request, found: { path: string; type: FileType; full?: string }, token: string, file: string) {
  const url = new URL(req.url);
  const range = req.headers.get("range");
  let type: string = found.type;
  let res = found.full && url.searchParams.has("full") ? await getFile(found.full, token, range, req.signal) : null;
  if (res && res.ok) type = "image/webp";
  else res = await getFile(found.path, token, range, req.signal);
  if (!res) return new Response("Couldn't reach the Library", { status: 502, headers: { "Cache-Control": "no-store" } });
  // Supabase says 400 for a file that isn't there (or isn't theirs to read)
  if (res.status === 404 || res.status === 400) return notFound();
  if (res.status === 416) return new Response(null, { status: 416, headers: { "Content-Range": res.headers.get("content-range") ?? "" } });
  if (!res.ok) return new Response("Couldn't reach the Library", { status: 502, headers: { "Cache-Control": "no-store" } });

  const headers = new Headers({
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    // only for this person's own browser; a file never changes once it's made
    "Cache-Control": "private, max-age=31536000, immutable",
    "X-Content-Type-Options": "nosniff",
    "Content-Disposition": `${url.searchParams.has("download") ? "attachment" : "inline"}; filename="odyssey-${fileName(file.slice(0, 32), type as FileType)}"`,
  });
  for (const h of ["content-length", "content-range", "etag", "last-modified"]) {
    const v = res.headers.get(h);
    if (v) headers.set(h, v);
  }
  return new Response(res.body, { status: res.status, headers });
}
