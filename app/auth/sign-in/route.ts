// /auth/sign-in?provider=google|github: starts signing in to Odyssey Playground. Supabase sends the
// person to Google or GitHub, which sends them back to /auth/callback. A plain link (not a form)
// so the site's form-action rule doesn't stand in the way of leaving for Google or GitHub.

import { NextResponse, type NextRequest } from "next/server";
import { signInMethods, type Provider } from "@/lib/server/playground-access";
import { supabase, supabaseEnv } from "@/lib/server/supabase";

export async function GET(request: NextRequest) {
  const back = (error?: string) => NextResponse.redirect(new URL(`/playground${error ? `?error=${error}` : ""}`, request.url));
  const provider = request.nextUrl.searchParams.get("provider") as Provider | null;
  if (!supabaseEnv()) return back();
  if (!provider || !(await signInMethods()).includes(provider)) return back("sign-in");

  const db = await supabase();
  const { data, error } = await db.auth.signInWithOAuth({
    provider,
    // the client keeps a one-time secret in a cookie and gets the URL to send them to
    options: { redirectTo: new URL("/auth/callback", request.url).toString(), skipBrowserRedirect: true },
  });
  if (error || !data.url) {
    console.error("[playground] sign-in:", error?.message);
    return back("sign-in");
  }
  return NextResponse.redirect(data.url);
}
