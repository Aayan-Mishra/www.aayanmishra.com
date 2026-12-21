// The reference pictures someone sends with a Playground request (lib/playground-references.ts), checked. A
// request with pictures from their device arrives as a form: "body", the same JSON other requests send, and a
// "reference" file for each. In the JSON, `references` lists them in order, each either "upload" (the next
// file), the id of one of their own Library pictures, or "kept:" and the id of one they keep in a project
// (lib/server/projects.ts). Files are passed on to Odyssey Pro's Space and never stored or logged here.

import { MAX_REFERENCES, REFERENCE_MAX_BYTES } from "@/lib/playground-references";

/** one reference to fetch or pass on */
export type Wanted = { item: string } | { kept: string } | { bytes: ArrayBuffer };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const isForm = (req: Request) => (req.headers.get("content-type") ?? "").toLowerCase().startsWith("multipart/form-data");

/** A form's JSON text and its files, or null if it isn't one of the page's. */
export async function readForm(req: Request): Promise<{ text: string; files: File[] } | null> {
  const most = MAX_REFERENCES * REFERENCE_MAX_BYTES + 64 * 1024;
  if (Number(req.headers.get("content-length") ?? 0) > most) return null;
  try {
    const form = await req.formData();
    const text = form.get("body");
    const files = form.getAll("reference");
    if (typeof text !== "string" || !files.every((f): f is File => typeof f !== "string")) return null;
    return { text, files };
  } catch {
    return null;
  }
}

/** The page always sends JPEGs, which start with these bytes; anything else isn't passed on. */
const isJpeg = (bytes: ArrayBuffer) => {
  const b = new Uint8Array(bytes.slice(0, 3));
  return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
};

/** One picture from the page, or what's wrong with it. */
export async function checkUpload(file: File): Promise<{ bytes: ArrayBuffer } | { error: string }> {
  if (!file.size || file.size > REFERENCE_MAX_BYTES) return { error: "One of those pictures is too big. Try another." };
  const bytes = await file.arrayBuffer();
  return isJpeg(bytes) ? { bytes } : { error: "One of those pictures couldn't be opened. Try another." };
}

/** The references a request lists, in order, or what's wrong with them. */
export async function wantedReferences(listed: unknown, files: File[]): Promise<{ wanted: Wanted[] } | { error: string }> {
  const bad = { error: "Bad request." };
  const list = listed === undefined ? [] : listed;
  if (!Array.isArray(list)) return bad;
  if (list.length > MAX_REFERENCES || files.length > MAX_REFERENCES) return { error: `Use up to ${MAX_REFERENCES} reference pictures.` };
  if (list.filter((r) => r === "upload").length !== files.length) return bad;
  const next = files.values();
  const wanted: Wanted[] = [];
  for (const r of list) {
    if (r === "upload") {
      const upload = await checkUpload(next.next().value!);
      if ("error" in upload) return upload;
      wanted.push(upload);
    } else if (typeof r === "string" && UUID.test(r)) wanted.push({ item: r });
    else if (typeof r === "string" && r.startsWith("kept:") && UUID.test(r.slice(5))) wanted.push({ kept: r.slice(5) });
    else return bad;
  }
  return { wanted };
}
