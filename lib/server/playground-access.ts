// Who may use Odyssey Playground. It's invite-only: people sign in, join the waitlist, and an admin
// lets them in (app/playground/admin). The rules themselves live in the database
// (supabase/migrations/…_playground_access.sql); this reads where someone stands.

import { connection } from "next/server";
import { cache } from "react";
import { AGREEMENT } from "../playground-policies";
import type { Icon } from "../profile-icons";
import { everyonesIcons, iconOf } from "./icons";
import { supabase, supabaseEnv } from "./supabase";

/** Ways to sign in, in the order the buttons show. A button only shows once its way is turned on in
 *  Supabase (Authentication > Sign In / Providers): see signInMethods(). */
export const SIGN_IN = ["google", "github"] as const;
export type Provider = (typeof SIGN_IN)[number];

/** The ways to sign in that are turned on in Supabase, checked at most every 5 minutes. If Supabase
 *  can't be asked, all of them (a button that isn't on just fails back to the Playground). */
export async function signInMethods(): Promise<Provider[]> {
  const env = supabaseEnv();
  if (!env) return [];
  try {
    const res = await fetch(`${env.url}/auth/v1/settings`, {
      headers: { apikey: env.key },
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [...SIGN_IN];
    const { external } = (await res.json()) as { external?: Record<string, boolean> };
    return SIGN_IN.filter((p) => external?.[p] === true);
  } catch {
    return [...SIGN_IN];
  }
}

export type Status = "waiting" | "approved" | "declined";
export type Viewer = { name: string; email: string | null; isAdmin: boolean; icon: Icon };

export type Access =
  /** Supabase isn't set up, or can't be reached: nobody gets in */
  | { state: "closed"; why: "not-set-up" | "error" }
  | { state: "signed-out" }
  /** signed in, not on the waitlist yet */
  | { state: "new"; viewer: Viewer }
  | { state: "waiting"; viewer: Viewer; joinedAt: string; note: string | null }
  | { state: "declined"; viewer: Viewer }
  /** let in (or an admin); `waiting` is how many are on the list, for admins. `userId` stays on the server.
   *  `agreed`: they've accepted the policies as they are now (lib/playground-policies.ts) */
  | { state: "in"; viewer: Viewer; waiting: number; userId: string; agreed: boolean };

export type Person = {
  user_id: string;
  email: string | null;
  name: string | null;
  note: string | null;
  status: Status;
  joined_at: string;
  decided_at: string | null;
  icon: Icon;
};

/** the database's answer when a table hasn't been made yet */
const NO_TABLE = new Set(["42P01", "PGRST205"]);
let warnedAgreements = false;

function nameOf(email: string | null, meta: Record<string, unknown> | undefined) {
  for (const k of ["full_name", "name", "user_name"]) {
    const v = meta?.[k];
    if (typeof v === "string" && v.trim()) return v.trim().slice(0, 80);
  }
  return email?.split("@")[0] ?? "you";
}

/** Where the person making this request stands. Asked once per request. */
export const getAccess = cache(async (): Promise<Access> => {
  // always per request, even when Supabase isn't set up where the site was built
  await connection();
  if (!supabaseEnv()) return { state: "closed", why: "not-set-up" };
  try {
    const db = await supabase();
    // checks the session's signature, so a made-up cookie gets nowhere
    const { data } = await db.auth.getClaims();
    const claims = data?.claims;
    if (!claims?.sub) return { state: "signed-out" };
    const email = typeof claims.email === "string" ? claims.email : null;

    const [row, admin, agreement] = await Promise.all([
      db.from("playground_access").select("status, note, joined_at").eq("user_id", claims.sub).maybeSingle(),
      db.rpc("is_playground_admin"),
      db.from("playground_agreements").select("version").eq("user_id", claims.sub).eq("version", AGREEMENT).maybeSingle(),
    ]);
    if (row.error) throw row.error;
    if (admin.error) throw admin.error;
    // until the agreements' SQL has been run there's nowhere to record it, so nobody is asked
    const noTable = !!agreement.error && NO_TABLE.has(agreement.error.code);
    if (agreement.error && !noTable) throw agreement.error;
    if (noTable && !warnedAgreements) {
      warnedAgreements = true;
      console.warn("[playground] the agreements table isn't there yet, so nobody is asked to accept the policies: run supabase/migrations/…_playground_agreements.sql");
    }
    const isAdmin = admin.data === true;
    const viewer: Viewer = { name: nameOf(email, claims.user_metadata), email, isAdmin, icon: iconOf(claims.sub, claims.user_metadata) };
    const mine = row.data as Pick<Person, "status" | "note" | "joined_at"> | null;

    if (isAdmin || mine?.status === "approved") {
      let waiting = 0;
      if (isAdmin) {
        const { count } = await db.from("playground_access").select("user_id", { count: "exact", head: true }).eq("status", "waiting");
        waiting = count ?? 0;
      }
      return { state: "in", viewer, waiting, userId: claims.sub, agreed: noTable || !!agreement.data };
    }
    if (!mine) return { state: "new", viewer };
    if (mine.status === "declined") return { state: "declined", viewer };
    return { state: "waiting", viewer, joinedAt: mine.joined_at, note: mine.note };
  } catch (e) {
    console.error("[playground] can't check who may use it:", e);
    return { state: "closed", why: "error" };
  }
});

/** The signed-in person's id and session token, once the session is checked; null if nobody is signed
 *  in. Cheaper than getAccess(). The token stays on the server. */
export async function signedInSession(): Promise<{ id: string; token: string } | null> {
  if (!supabaseEnv()) return null;
  try {
    const db = await supabase();
    const { data } = await db.auth.getClaims();
    const sub = data?.claims?.sub;
    if (typeof sub !== "string" || !/^[0-9a-f-]{36}$/.test(sub)) return null;
    // the same session getClaims() just checked
    const { data: got } = await db.auth.getSession();
    const token = got.session?.access_token;
    return token ? { id: sub, token } : null;
  } catch {
    return null;
  }
}

/** True if the person making this request is an admin. */
export async function isAdmin() {
  const access = await getAccess();
  return access.state === "in" && access.viewer.isAdmin;
}

/** Everyone on the waitlist and the emails let in ahead of time. Admins only (the database refuses
 *  anyone else, and returns just their own row). */
export async function waitlist() {
  const db = await supabase();
  const [people, invites, icon] = await Promise.all([
    db.from("playground_access").select("user_id, email, name, note, status, joined_at, decided_at").order("joined_at").limit(2000),
    db.from("playground_invites").select("email, invited_at").order("invited_at", { ascending: false }).limit(500),
    everyonesIcons(),
  ]);
  if (people.error) throw people.error;
  if (invites.error) throw invites.error;
  const rows = people.data as Omit<Person, "icon">[];
  const joined = new Set(rows.map((p) => p.email?.toLowerCase()));
  return {
    people: rows.map((p): Person => ({ ...p, icon: icon(p.user_id) })),
    // invites nobody has used yet
    invites: (invites.data as { email: string; invited_at: string }[]).filter((i) => !joined.has(i.email)),
  };
}
