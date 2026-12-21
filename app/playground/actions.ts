"use server";

// What the Playground's forms do: join the waitlist, sign out, accept the policies, delete something from
// your Library or say how it came out, change your icon, save and delete your projects, take a reference out
// of one, and (admins) let people in.
// Each one checks who's asking itself, and the database checks again: neither relies on the page.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { logEvent } from "@/lib/server/events";
import { ICON_LIMITS, RATE_LIMITS } from "@/lib/server/guard";
import { keepIcon } from "@/lib/server/icons";
import { deleteMine, forgetLibrary } from "@/lib/server/library";
import { getAccess, isAdmin } from "@/lib/server/playground-access";
import { dropProject, dropReference, forgetProjects, keepProject } from "@/lib/server/projects";
import { limit } from "@/lib/server/rate-limit";
import { rate } from "@/lib/server/ratings";
import { supabase, supabaseEnv } from "@/lib/server/supabase";
import { AGREEMENT, POLICIES } from "@/lib/playground-policies";
import { tidyProject, type ProjectDraft } from "@/lib/playground-projects";
import { tidyRating, type Rating } from "@/lib/playground-ratings";
import { readIcon } from "@/lib/profile-icons";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DECISIONS = new Set(["waiting", "approved", "declined"]);

export async function joinWaitlist(form: FormData) {
  if (!supabaseEnv()) redirect("/playground");
  const note = String(form.get("note") ?? "").slice(0, 280);
  const db = await supabase();
  const { error } = await db.rpc("join_playground_waitlist", { note });
  if (error) {
    console.error("[playground] join:", error.message);
    redirect("/playground?error=join");
  }
  redirect("/playground");
}

export async function signOut() {
  if (supabaseEnv()) {
    const db = await supabase();
    await db.auth.signOut({ scope: "local" });
  }
  redirect("/playground");
}

/** Records that the signed-in person has read and accepted the Privacy Policy, the Terms and the Testing
 *  Policy, once they've ticked all three. Only for people let in; the database checks that again. */
export async function agree(form: FormData): Promise<{ ok: boolean }> {
  if (!POLICIES.every((p) => form.get(p.field) === "on")) return { ok: false };
  const access = await getAccess();
  if (access.state !== "in") return { ok: false };
  if (access.agreed) return { ok: true };
  const db = await supabase();
  const { error } = await db.rpc("accept_playground_policies", { policy_version: AGREEMENT });
  if (error) {
    console.error("[playground] agree:", error.message);
    return { ok: false };
  }
  return { ok: true };
}

/** Admins: let someone in, decline them, or put them back on the list. */
export async function decide(form: FormData) {
  if (!(await isAdmin())) redirect("/playground");
  const person = String(form.get("person") ?? "");
  const decision = String(form.get("decision") ?? "");
  if (!UUID.test(person) || !DECISIONS.has(decision)) redirect("/playground/admin?done=bad");
  const db = await supabase();
  const { error } = await db.rpc("decide_playground_access", { person, decision });
  if (error) {
    console.error("[playground] decide:", error.message);
    redirect("/playground/admin?done=failed");
  }
  // their access has ended, so what they made goes too (the Privacy Policy says so)
  if (decision === "declined") {
    try {
      await Promise.all([forgetLibrary(person), forgetProjects(person)]);
    } catch (e) {
      console.error("[playground] forget:", e instanceof Error ? e.message : e);
    }
  }
  revalidatePath("/playground/admin");
}

/** Deletes one of your own things from your Library, and its file. */
export async function deleteItem(id: string): Promise<{ ok: boolean }> {
  if (typeof id !== "string" || !UUID.test(id)) return { ok: false };
  const access = await getAccess();
  if (access.state !== "in") return { ok: false };
  try {
    const job = await deleteMine(id);
    if (job) logEvent(access.userId, "deleted", { job, detail: { item: id } });
    return { ok: !!job };
  } catch (e) {
    console.error("[playground] delete:", e instanceof Error ? e.message : e);
    return { ok: false };
  }
}

/** Says how one of your own things came out: a thumbs up, or a thumbs down and what was off. Null takes it back. */
export async function rateItem(id: string, value: Rating | null): Promise<{ ok: boolean }> {
  const rating = tidyRating(value);
  if (typeof id !== "string" || !UUID.test(id) || rating === undefined) return { ok: false };
  const access = await getAccess();
  if (access.state !== "in" || !access.agreed || !(await limit("pg-rate", access.userId, RATE_LIMITS))) return { ok: false };
  try {
    return { ok: await rate(id, rating) };
  } catch (e) {
    console.error("[playground] rate:", (e as { message?: string })?.message ?? e);
    return { ok: false };
  }
}

/** Changes the signed-in person's profile icon to this one, written as in lib/profile-icons.ts. */
export async function saveIcon(value: string): Promise<{ ok: boolean }> {
  const icon = readIcon(value);
  if (!icon) return { ok: false };
  const access = await getAccess();
  if (access.state !== "in" || !access.agreed || !(await limit("pg-icon", access.userId, ICON_LIMITS))) return { ok: false };
  try {
    await keepIcon(icon);
    return { ok: true };
  } catch (e) {
    console.error("[playground] icon:", (e as { message?: string })?.message ?? e);
    return { ok: false };
  }
}

/** Makes a project, or changes one of your own (`id`), and returns it as it was saved. */
export async function saveProject(id: string | null, value: unknown): Promise<{ project: ProjectDraft & { id: string } } | { error: string }> {
  if (id !== null && (typeof id !== "string" || !UUID.test(id))) return { error: "That project couldn't be found." };
  const tidy = tidyProject(value);
  if ("error" in tidy) return tidy;
  const access = await getAccess();
  if (access.state !== "in") return { error: "Sign in to the Playground again." };
  if (!access.agreed) return { error: "Accept the Privacy Policy, Terms and Testing Policy first." };
  const saved = await keepProject(id, tidy.draft);
  return "error" in saved ? saved : { project: { id: saved.id, ...tidy.draft } };
}

/** Deletes one of your own projects. What was made in it stays in your Library. */
export async function deleteProject(id: string): Promise<{ ok: boolean }> {
  if (typeof id !== "string" || !UUID.test(id)) return { ok: false };
  const access = await getAccess();
  if (access.state !== "in") return { ok: false };
  try {
    return { ok: await dropProject(access.userId, id) };
  } catch (e) {
    console.error("[playground] delete project:", (e as { message?: string })?.message ?? e);
    return { ok: false };
  }
}

/** Takes a reference picture out of one of your own projects, and deletes its file if it's not in your Library. */
export async function removeReference(id: string): Promise<{ ok: boolean }> {
  if (typeof id !== "string" || !UUID.test(id)) return { ok: false };
  const access = await getAccess();
  if (access.state !== "in") return { ok: false };
  try {
    return { ok: await dropReference(id) };
  } catch (e) {
    console.error("[playground] remove reference:", (e as { message?: string })?.message ?? e);
    return { ok: false };
  }
}

/** Admins: let an email in, now if they're on the list, otherwise as soon as they join. */
export async function invite(form: FormData) {
  if (!(await isAdmin())) redirect("/playground");
  const address = String(form.get("email") ?? "").trim().slice(0, 254);
  const db = await supabase();
  const { data, error } = await db.rpc("invite_to_playground", { address });
  if (error) redirect("/playground/admin?done=bad-email");
  redirect(`/playground/admin?done=${data === "approved" ? "let-in" : "invited"}`);
}

/** Admins: take back an invite nobody has used. */
export async function uninvite(form: FormData) {
  if (!(await isAdmin())) redirect("/playground");
  const db = await supabase();
  await db.rpc("uninvite_from_playground", { address: String(form.get("email") ?? "") });
  revalidatePath("/playground/admin");
}
