// Runs before the two Playgrounds' pages (and only those): keeps a signed-in person's Supabase session
// fresh. Pages can't save cookies, so without this a session would lapse after an hour. Who may see
// what is checked again in each page and form, not here.

import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { COOKIE_OPTIONS, supabaseEnv } from "@/lib/server/supabase";

export async function proxy(request: NextRequest) {
  const env = supabaseEnv();
  if (!env) return NextResponse.next();
  let response = NextResponse.next({ request });
  const db = createServerClient(env.url, env.key, {
    cookieOptions: COOKIE_OPTIONS,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(list, headers) {
        list.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        // a response that sets someone's session must never be cached and shown to someone else
        Object.entries(headers).forEach(([k, v]) => response.headers.set(k, v));
      },
    },
  });
  // refreshes the session if it's about to run out (and checks it)
  await db.auth.getClaims();
  return response;
}

export const config = {
  matcher: ["/playground/:path*", "/pantheon/:path*"],
};
