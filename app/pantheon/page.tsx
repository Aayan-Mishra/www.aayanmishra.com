// /pantheon: Pantheon Playground, for talking to the language models (Athena, Atlas). It's for the same people as
// Odyssey Playground, so signing in, the waitlist and accepting the policies all happen there; anyone who isn't in
// yet is sent to it.

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Pantheon } from "@/components/pantheon/studio";
import { profile } from "@/lib/portfolio";
import { pantheonModels, today } from "@/lib/server/pantheon";
import { getAccess } from "@/lib/server/playground-access";
import { scramble } from "@/lib/server/tickets";

export const metadata: Metadata = {
  title: `Pantheon Playground — ${profile.name}`,
  description: "Talk to Athena and Atlas, my own language models.",
  // invite-only: kept out of search results
  robots: { index: false, follow: false },
};

export default async function PantheonPage() {
  const access = await getAccess();
  if (access.state !== "in") redirect("/playground");
  // the page asks again by itself, so it doesn't wait long for a Space that's slow to say
  const [models, day] = await Promise.all([pantheonModels(2000), today({ id: access.userId, isAdmin: access.viewer.isAdmin })]);
  return <Pantheon viewer={access.viewer} person={scramble(`chats:${access.userId}`)} agreed={access.agreed} models={models} today={day} />;
}
