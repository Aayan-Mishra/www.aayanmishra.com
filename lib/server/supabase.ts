// Supabase, for Odyssey Playground's sign-in and waitlist. Only the server talks to Supabase: the
// site's content security policy lets pages fetch from this site alone, and keeping the keys off the
// page means there's nothing for a visitor to call Supabase with. What people may read or change is
// enforced in the database itself (supabase/migrations), whoever calls it.
import "server-only";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";

/** The project's URL and publishable (or legacy anon) key; null if Supabase isn't set up. Accepts the
 *  names Vercel's Supabase integration uses too. */
export function supabaseEnv() {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && key ? { url, key } : null;
}

/** How the session cookies are set: only the server reads them (pages never talk to Supabase), so no
 *  script on a page can, only over HTTPS once the site is live, and not sent along with requests that
 *  start on other sites, apart from following a link here. */
export const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
};

/** A client acting as whoever is signed in (from their cookies). Make a new one for each request. In a
 *  page it can't save refreshed sessions: proxy.ts does that before the page runs. */
export async function supabase() {
  const env = supabaseEnv();
  if (!env) throw new Error("Supabase isn't set up (SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY)");
  const store = await cookies();
  return createServerClient(env.url, env.key, {
    cookieOptions: COOKIE_OPTIONS,
    cookies: {
      getAll: () => store.getAll(),
      setAll(list) {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // called from a page, which can't set cookies: proxy.ts keeps the session fresh instead
        }
      },
    },
  });
}

/** The secret key (sb_secret_…), or the legacy service_role key. Never a publishable one. */
export function secretKey() {
  const key = (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  return key.startsWith("sb_secret_") || key.startsWith("eyJ") ? key : "";
}

/** A client with the project's secret key, which gets past the database's rules: only for what only this
 *  server may do (storing files, counting each person's GPU time). Null if the key isn't set. */
export function serverClient() {
  const env = supabaseEnv();
  const key = secretKey();
  if (!env || !key) return null;
  return createClient(env.url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
}
