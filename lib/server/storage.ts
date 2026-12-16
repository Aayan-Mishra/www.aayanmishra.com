// Supabase Storage, where Odyssey Playground keeps the files people make (lib/server/library.ts): one
// private bucket, "playground-library", with a folder for each person: <user id>/<job>.<ext>, and for a
// picture its 16 MP original beside it, <job>-full.webp.
//  - Only this server puts files in and takes them out, with the project's secret key, which stays on
//    the server. The bucket lets nobody else write, so nobody can store a file of their own.
//  - Files are read as the signed-in person (app/playground/file/[file]), and the database only lets
//    each person read their own folder (supabase/migrations/…_playground_library.sql).

import { createClient } from "@supabase/supabase-js";
import { supabaseEnv } from "./supabase";

export const BUCKET = "playground-library";

/** The secret key (sb_secret_…), or the legacy service_role key. Never a publishable one. */
function secretKey() {
  const key = (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  return key.startsWith("sb_secret_") || key.startsWith("eyJ") ? key : "";
}

export const storageReady = () => !!supabaseEnv() && !!secretKey();

/** Paths are made by lib/server/library.ts from ids it checked; this refuses anything else. */
const PATH = /^[0-9a-f-]{36}\/[0-9a-f]{32}(\.(webp|png|jpg|mp4)|-full\.webp)$/;

function admin() {
  const env = supabaseEnv();
  const key = secretKey();
  if (!env || !key) return null;
  return createClient(env.url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }).storage.from(BUCKET);
}

/** Stores a file (again, if it's already there). True if Supabase kept it. */
export async function putFile(path: string, bytes: Uint8Array, type: string) {
  const bucket = admin();
  if (!bucket || !PATH.test(path)) return false;
  const { error } = await bucket.upload(path, bytes, { contentType: type, upsert: true, cacheControl: "31536000" });
  if (error) console.error("[storage] upload failed:", error.message);
  return !error;
}

/** Deletes files. True if they're gone (or were never there). */
export async function deleteFiles(paths: string[]) {
  const bucket = admin();
  const ok = paths.filter((p) => PATH.test(p));
  if (!bucket || ok.length !== paths.length) return false;
  if (!ok.length) return true;
  const { error } = await bucket.remove(ok);
  if (error) console.error("[storage] delete failed:", error.message);
  return !error;
}

/** A whole file, read by this server (to pass a video on to be redrawn at 2K). Null if it can't be. */
export async function readFile(path: string): Promise<ArrayBuffer | null> {
  const bucket = admin();
  if (!bucket || !PATH.test(path)) return null;
  const { data, error } = await bucket.download(path);
  if (error || !data) {
    console.error("[storage] download failed:", error?.message ?? "no data");
    return null;
  }
  return data.arrayBuffer();
}

/** A file, or part of it (`range`, as a browser asks for a video), read as the person whose session
 *  `token` is: Supabase refuses anyone else's folder. Null if Supabase can't be reached. */
export async function getFile(path: string, token: string, range: string | null, signal?: AbortSignal): Promise<Response | null> {
  const env = supabaseEnv();
  if (!env || !PATH.test(path)) return null;
  try {
    return await fetch(`${env.url}/storage/v1/object/authenticated/${BUCKET}/${path}`, {
      headers: {
        apikey: env.key,
        Authorization: `Bearer ${token}`,
        ...(range && /^bytes=\d*-\d*$/.test(range) && { Range: range }),
      },
      cache: "no-store",
      signal: signal ?? AbortSignal.timeout(30_000),
    });
  } catch (e) {
    console.error("[storage] read failed:", e instanceof Error ? e.message : e);
    return null;
  }
}
