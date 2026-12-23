// POST /pantheon/chat: one reply from one of the language models, for someone let in to the Playground
//   { model, messages, settings }  -> lines of JSON, one event each (ReplyEvent in lib/pantheon.ts)
// GET /pantheon/chat                 -> { models, today }: which models are ready, and what's left of the day
//
// What lets people in is the same as in Odyssey Playground: signed in, let in, and the policies accepted. Limits
// are per account and shared by all the server's instances (lib/server/rate-limit.ts). A message only counts
// towards someone's day once a model is on the GPU for it. Nothing said here is stored or logged: chats are kept
// by the page, in the browser (components/pantheon/chats.ts).

import type { ReplyEvent, Trouble } from "@/lib/pantheon";
import { DAILY_MESSAGES } from "@/lib/pantheon";
import { DAY, PANTHEON_LIMITS, PANTHEON_REQUESTS } from "@/lib/server/guard";
import { messagesBack, pantheonModels, pantheonReady, readChat, reply, today } from "@/lib/server/pantheon";
import { getAccess } from "@/lib/server/playground-access";
import { hitsSoFar, limit } from "@/lib/server/rate-limit";
import { sameOrigin } from "@/lib/server/request";

export const maxDuration = 60;
/** ends a reply in time to say so, before the request itself is cut off */
const REPLY_MS = 53_000;
/** a conversation at its longest, with room for the JSON around it */
const MAX_BODY_CHARS = 200_000;

const NO_STORE = { "Cache-Control": "no-store" };
const refuse = (status: number, error: Trouble, message: string) => Response.json({ type: "error", error, message } satisfies ReplyEvent, { status, headers: NO_STORE });

/** The person asking, if they may use this; otherwise the answer to give them. */
async function person() {
  const access = await getAccess();
  if (access.state !== "in") return { no: refuse(403, "signed-out", "Sign in to the Playground again.") };
  if (!access.agreed) return { no: refuse(403, "signed-out", "Accept the Playground's policies first.") };
  if (!(await limit("pantheon-ask", access.userId, PANTHEON_REQUESTS))) return { no: refuse(429, "limited", "That's a lot of requests at once. Give it a minute.") };
  return { id: access.userId, isAdmin: access.viewer.isAdmin };
}

export async function GET(req: Request) {
  if (!sameOrigin(req)) return refuse(403, "failed", "Not allowed.");
  const who = await person();
  if ("no" in who) return who.no;
  const [models, day] = await Promise.all([pantheonModels(), today(who)]);
  return Response.json({ models, today: day }, { headers: NO_STORE });
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return refuse(403, "failed", "Not allowed.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY_CHARS * 4) return refuse(413, "too-long", "That's too long to send.");
  const who = await person();
  if ("no" in who) return who.no;

  let chat: ReturnType<typeof readChat> = null;
  try {
    const raw = await req.text();
    if (raw.length <= MAX_BODY_CHARS) chat = readChat(JSON.parse(raw));
  } catch {}
  if (!chat) return refuse(400, "failed", "That message couldn't be sent.");

  if (!pantheonReady()) return refuse(503, "closed", "The language models aren't connected right now.");
  const model = (await pantheonModels()).find((m) => m.id === chat.model);
  if (!model) return refuse(400, "failed", "That model isn't here any more. Pick another one.");
  if (model.stage === "starting") return refuse(503, "waking", `${model.name} is starting up.`);
  if (model.stage === "off") return refuse(503, "closed", `${model.name} isn't running right now.`);

  if (!who.isAdmin && (await hitsSoFar("pantheon-day", who.id, DAY)) >= DAILY_MESSAGES)
    return refuse(429, "used-up", `You've used today's ${DAILY_MESSAGES} messages. They're back ${messagesBack()}.`);
  if (!(await limit("pantheon", who.id, PANTHEON_LIMITS))) return refuse(429, "limited", "You're sending messages quickly. Give it a minute.");

  // stops the model, and frees its GPU, when the page stops listening
  const gone = new AbortController();
  const signal = AbortSignal.any([req.signal, gone.signal]);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: ReplyEvent) => !signal.aborted && controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
      try {
        for await (const e of reply(chat, model, signal, REPLY_MS)) {
          if (e.type === "loaded" && !who.isAdmin) await limit("pantheon-day", who.id, [{ windowMs: DAY, max: DAILY_MESSAGES }]);
          send(e);
        }
      } catch (e) {
        console.error("[pantheon]", e instanceof Error ? e.message : e);
        send({ type: "error", error: "failed", message: "It couldn't answer just now. Try again." });
      } finally {
        try {
          controller.close();
        } catch {}
      }
    },
    cancel: () => gone.abort(),
  });
  return new Response(stream, { headers: { ...NO_STORE, "Content-Type": "application/x-ndjson; charset=utf-8", "X-Accel-Buffering": "no" } });
}
