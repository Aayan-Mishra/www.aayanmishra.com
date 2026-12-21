// GET /playground/gpu: how much of today's GPU time is left for the person asking, and when it fills up
// again, for the sidebar to keep current (lib/server/playground-gpu.ts). Most people are sent only their own
// share; only admins are sent how much of admin time and everyone's time is used. Only for people let in to the
// Playground.

import { getAccess } from "@/lib/server/playground-access";
import { gpuLeft } from "@/lib/server/playground-gpu";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET() {
  const access = await getAccess();
  if (access.state !== "in") return json({ error: "Sign in to the Playground again." }, 401);
  // asked for once a minute and when something starts or finishes, so it's worth a fresh count
  return json({ gpu: await gpuLeft({ id: access.userId, isAdmin: access.viewer.isAdmin }, 5_000) });
}
