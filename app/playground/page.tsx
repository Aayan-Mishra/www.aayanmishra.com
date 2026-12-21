// /playground: Odyssey Playground. Invite-only: people sign in and join the waitlist, and only those
// let in (or admins) see the Playground itself. Who stands where is in the database
// (lib/server/playground-access.ts). What people make is saved to their Library (lib/server/library.ts), and
// anything still being made when they last left is picked up again (lib/server/running.ts).

import type { Metadata } from "next";
import { Gate } from "@/components/playground/gate";
import { isPage } from "@/components/playground/pages";
import { Studio } from "@/components/playground/studio";
import { profile } from "@/lib/portfolio";
import { benchData } from "@/lib/server/bench";
import { LIBRARY_LIMIT_BYTES, myLibrary } from "@/lib/server/library";
import { proReady, qualityReady } from "@/lib/server/odyssey";
import { getAccess, signInMethods } from "@/lib/server/playground-access";
import { gpuLeft } from "@/lib/server/playground-gpu";
import { myProjects } from "@/lib/server/projects";
import { myRatings } from "@/lib/server/ratings";
import { lately, unfinished } from "@/lib/server/running";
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
    const [library, projects, gpu, ratings, log, bench] = await Promise.all([
      myLibrary().catch((e) => {
        console.error("[playground] library:", e instanceof Error ? e.message : e);
        return null;
      }),
      myProjects().catch((e) => {
        console.error("[playground] projects:", (e as { message?: string })?.message ?? e);
        return "failed" as const;
      }),
      gpuLeft({ id: access.userId, isAdmin: access.viewer.isAdmin }),
      myRatings(access.userId),
      lately(access.userId),
      benchData(),
    ]);
    // which project each thing is in, if any
    const placed = projects && projects !== "failed" ? projects.placed : {};
    const items = library?.map((i) => (placed[i.id] ? { ...i, project: placed[i.id] } : i));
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
        bench={bench}
        library={items ? { items, limit: LIBRARY_LIMIT_BYTES } : null}
        running={log && unfinished(access.userId, log, items ?? [])}
        ratings={ratings}
        projects={projects === "failed" ? null : projects?.list}
        keeps={projects !== "failed" && !!projects?.keeps}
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
