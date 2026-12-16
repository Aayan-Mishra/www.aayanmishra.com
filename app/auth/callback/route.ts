// /auth/callback: where Google or GitHub (by way of Supabase) send people back after signing in.
// Swaps the one-time code for a session (it only works in the browser that started signing in),
// then back to the Playground, which shows where they stand.

import { NextResponse, type NextRequest } from "next/server";
import { supabase, supabaseEnv } from "@/lib/server/supabase";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  if (code && supabaseEnv()) {
    const db = await supabase();
    const { error } = await db.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL("/playground", request.url));
    console.error("[playground] callback:", error.message);
  }
  // cancelled at Google or GitHub, an old link, or a different browser
  return NextResponse.redirect(new URL("/playground?error=sign-in", request.url));
}
