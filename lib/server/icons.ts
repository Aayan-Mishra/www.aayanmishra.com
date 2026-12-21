// The profile icons people have picked (lib/profile-icons.ts), kept with their account in Supabase's own
// record of it (its user_metadata), so there's no table for them and each page already has the signed-in
// person's from their session. People can write anything they like there, so what's read back is always
// checked against the sets, and nothing else is decided from it.

import { iconFor, readIcon, writeIcon, type Icon } from "@/lib/profile-icons";
import { serverClient, supabase } from "./supabase";

const KEY = "playground_icon";

/** Someone's icon: the one they picked, or the one worked out from their account. */
export const iconOf = (person: string, meta: Record<string, unknown> | undefined): Icon => readIcon(meta?.[KEY]) ?? iconFor(person);

/** Saves the signed-in person's icon. */
export async function keepIcon(icon: Icon) {
  const db = await supabase();
  const { error } = await db.auth.updateUser({ data: { [KEY]: writeIcon(icon) } });
  if (error) throw error;
  // the session still says the old one until it's renewed, which would be within the hour anyway
  const renewed = await db.auth.refreshSession();
  if (renewed.error) console.error("[icons] saved, but the session wasn't renewed:", renewed.error.message);
}

/** Admins' pages: a way to look up anyone's icon by their id. If the accounts can't be read, or for anyone
 *  past the first 1000, it's the automatic one. */
export async function everyonesIcons(): Promise<(person: string) => Icon> {
  const picked = new Map<string, Icon>();
  try {
    const { data, error } = (await serverClient()?.auth.admin.listUsers({ perPage: 1000 })) ?? {};
    if (error) throw error;
    for (const u of data?.users ?? []) picked.set(u.id, iconOf(u.id, u.user_metadata));
  } catch (e) {
    console.error("[icons]", e instanceof Error ? e.message : e);
  }
  return (person) => picked.get(person) ?? iconFor(person);
}
