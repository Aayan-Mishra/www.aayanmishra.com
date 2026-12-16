// GET /playground/gpu: how much of today's shared GPU time is left for the Playground (and Bloom), and
// when it fills up again, for the sidebar to keep current. Only for people let in to the Playground.

import { getAccess } from "@/lib/server/playground-access";
import { gpuLeft } from "@/lib/server/playground-gpu";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET() {
  const access = await getAccess();
  if (access.state !== "in") return json({ error: "Sign in to the Playground again." }, 401);
  return json({ gpu: await gpuLeft() });
}
