// Whether a Hugging Face Space is awake. A Space nobody has used for a while goes to sleep, and the first
// request after that wakes it, which takes longer than one of this site's requests may. Asking Hugging Face
// first lets the Playground say it's waking up and wait, instead of timing out as if it were broken.

import "server-only";

/** "unknown" when Hugging Face can't be asked: carry on as if it were awake. */
export type SpaceState = "awake" | "waking" | "down" | "unknown";

const HUB = "https://huggingface.co/api";
/** how long each answer is believed, so asking often doesn't mean asking Hugging Face often */
const BELIEVED_MS: Record<SpaceState, number> = { awake: 20_000, waking: 5_000, down: 5_000, unknown: 5_000 };

// still answering while a new version of it builds or starts
const AWAKE = new Set(["RUNNING", "RUNNING_BUILDING", "RUNNING_APP_STARTING"]);
const WAKING = new Set(["SLEEPING", "APP_STARTING", "BUILDING"]);
const DOWN = new Set(["PAUSED", "STOPPED", "RUNTIME_ERROR", "BUILD_ERROR", "CONFIG_ERROR", "NO_APP_FILE", "DELETING"]);

const ids = new Map<string, string>();
const last = new Map<string, { state: SpaceState; at: number }>();

const auth = () => ({ Authorization: `Bearer ${process.env.HF_TOKEN}` });

async function hub(path: string): Promise<unknown> {
  const res = await fetch(`${HUB}${path}`, { headers: auth(), cache: "no-store", signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** The Space's id (owner/name) from its address: the one of the token's own Spaces that lives there. */
async function idOf(base: string): Promise<string> {
  const known = ids.get(base);
  if (known) return known;
  const address = new URL(base).hostname.replace(/\.hf\.space$/, "");
  const { name } = (await hub("/whoami-v2")) as { name?: string };
  if (!name) throw new Error("no account");
  const spaces = (await hub(`/spaces?author=${encodeURIComponent(name)}&limit=100`)) as { id: string }[];
  const id = spaces.find((s) => s.id.toLowerCase().replace(/[^a-z0-9]+/g, "-") === address)?.id;
  if (!id) throw new Error("no Space at that address");
  ids.set(base, id);
  return id;
}

async function ask(base: string): Promise<SpaceState> {
  try {
    const { stage = "" } = (await hub(`/spaces/${await idOf(base)}/runtime`)) as { stage?: string };
    if (AWAKE.has(stage)) return "awake";
    // any visit wakes it; it won't answer until it's up, so don't wait for that
    if (stage === "SLEEPING") await fetch(base, { headers: auth(), cache: "no-store", signal: AbortSignal.timeout(3000) }).catch(() => {});
    if (WAKING.has(stage)) return "waking";
    console.error(`[space-state] the Space is ${stage || "in no known state"}`);
    return DOWN.has(stage) ? "down" : "unknown";
  } catch (e) {
    console.error(`[space-state] couldn't ask: ${e instanceof Error ? e.message : "failed"}`);
    return "unknown";
  }
}

/** Whether the Space at `url` is awake; if it's asleep, this also wakes it. `fresh` asks again even if it
 *  was asked a moment ago. */
export async function spaceState(url: string | undefined, fresh = false): Promise<SpaceState> {
  const base = url?.replace(/\/+$/, "");
  if (!base || !process.env.HF_TOKEN) return "unknown";
  const known = last.get(base);
  if (!fresh && known && Date.now() - known.at < BELIEVED_MS[known.state]) return known.state;
  const state = await ask(base);
  last.set(base, { state, at: Date.now() });
  return state;
}
