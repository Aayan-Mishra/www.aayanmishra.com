// /playground: Odyssey Playground. Invite-only: people sign in and join the waitlist, and only those
// let in (or admins) see the Playground itself. Who stands where is in the database
// (lib/server/playground-access.ts). What people make is saved to their Library (lib/server/library.ts).

import type { Metadata } from "next";
import { Gate } from "@/components/playground/gate";
import { isPage } from "@/components/playground/pages";
import { Studio } from "@/components/playground/studio";
import { profile } from "@/lib/portfolio";
import { LIBRARY_LIMIT_BYTES, myLibrary } from "@/lib/server/library";
import { proReady, qualityReady } from "@/lib/server/odyssey";
import { getAccess, signInMethods } from "@/lib/server/playground-access";
import { gpuLeft } from "@/lib/server/playground-gpu";
import { storageReady } from "@/lib/server/storage";

export const metadata: Metadata = {
  title: `Odyssey Playground — ${profile.name}`,
  description: "Make images and short videos with sound with Odyssey Pro, and keep them in your own Library.",
  // invite-only: kept out of search results
  robots: { index: false, follow: false },
};

type Params = { error?: string; page?: string; q?: string };

export default async function PlaygroundPage({ searchParams }: { searchParams: Promise<Params> }) {
  const access = await getAccess();
  if (access.state === "in") {
    const { page, q } = await searchParams;
    const [library, gpu] = await Promise.all([
      myLibrary().catch((e) => {
        console.error("[playground] library:", e instanceof Error ? e.message : e);
        return null;
      }),
      gpuLeft({ id: access.userId, isAdmin: access.viewer.isAdmin }),
    ]);
    const closed = !proReady()
      ? "Odyssey Pro isn't connected right now."
      : !storageReady()
        ? "The Library isn't set up yet, so making is paused."
        : undefined;
    return (
      <Studio
        viewer={access.viewer}
        waiting={access.waiting}
        agreed={access.agreed}
        library={library && { ...library, limit: LIBRARY_LIMIT_BYTES }}
        gpu={gpu}
        twoK={qualityReady()}
        closed={closed}
        start={{
          page: isPage(page) ? page : undefined,
          q: typeof q === "string" ? q.slice(0, 100) : undefined,
        }}
      />
    );
  }
  const [{ error }, methods] = await Promise.all([searchParams, access.state === "signed-out" ? signInMethods() : []]);
  return <Gate access={access} methods={methods} error={typeof error === "string" ? error : undefined} />;
}
