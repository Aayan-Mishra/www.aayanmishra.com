// GET /api/odyssey/video?f=<path>&t=<ticket>: a 2K clip from Odyssey Pro (quality), streamed from the
// OdysseyXL Space. The Space is private, so a visitor's browser can't load it there itself. Only clips the
// upscale step handed out (the ticket, lib/server/odyssey.ts) come through. Streamed, so Vercel's 4.5 MB
// limit on responses doesn't apply, and with range requests passed on, so the video can seek.

import type { NextRequest } from "next/server";
import { ODYSSEY_UPSCALE } from "@/lib/ai-config";
import { signedVideo } from "@/lib/server/odyssey";

export const maxDuration = 60;

const PASSED_ON = ["content-length", "content-range", "accept-ranges", "last-modified", "etag"];

const fail = (status: number, text: string) =>
  new Response(text, { status, headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" } });

export async function GET(req: NextRequest) {
  const path = signedVideo(req.nextUrl.searchParams.get("f"), req.nextUrl.searchParams.get("t"));
  if (!path) return fail(404, "Not found.");
  const base = process.env.ODYSSEY_SPACE_URL?.replace(/\/+$/, "");
  if (!base) return fail(503, "Not connected.");
  const token = process.env.HF_TOKEN;
  const range = req.headers.get("range");

  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(range && { Range: range }) },
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(ODYSSEY_UPSCALE.streamTimeoutMs)]),
      cache: "no-store",
    });
  } catch {
    return fail(502, "Couldn't reach it.");
  }
  // the Space keeps a clip for a day
  if (res.status === 404) return fail(410, "That video is no longer kept.");
  if (!res.ok || !res.body) return fail(502, "Couldn't fetch it.");

  const headers = new Headers({ "Content-Type": "video/mp4", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" });
  for (const name of PASSED_ON) {
    const value = res.headers.get(name);
    // a compressed reply arrives decompressed, so its length would be wrong
    if (value && !(name === "content-length" && res.headers.get("content-encoding"))) headers.set(name, value);
  }
  return new Response(res.body, { status: res.status, headers });
}
