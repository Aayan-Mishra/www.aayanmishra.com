// /playground/admin: the waitlist, for admins. Let people in, decline them, or let an email in before
// they've even signed up (components/playground/waitlist.tsx). Anyone else gets a 404 (and the database
// refuses them anyway).

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TABS, Waitlist } from "@/components/playground/waitlist";
import { getAccess, waitlist, type Status } from "@/lib/server/playground-access";
import { gpuLeft } from "@/lib/server/playground-gpu";

export const metadata: Metadata = {
  title: "Waitlist · Odyssey Playground",
  robots: { index: false, follow: false },
};

export default async function WaitlistPage({ searchParams }: { searchParams: Promise<{ show?: string; done?: string }> }) {
  const access = await getAccess();
  if (access.state !== "in" || !access.viewer.isAdmin) notFound();
  const [{ show: asked, done }, gpu, { people, invites }] = await Promise.all([searchParams, gpuLeft({ id: access.userId, isAdmin: true }), waitlist()]);
  const show: Status = TABS.some((t) => t.show === asked) ? (asked as Status) : "waiting";
  return <Waitlist viewer={access.viewer} waiting={access.waiting} gpu={gpu} people={people} invites={invites} show={show} done={done} />;
}
