// POST /api/chat: runs the portfolio agent (Groq, with Cloudflare as backup) and streams events
// back as NDJSON. Suggested questions get a saved answer instead (lib/server/saved-answers.ts).
//
// Loop: ask the model -> run any tools it calls against lib/portfolio.ts -> feed results back
// -> repeat until it answers in plain text. Text, tool steps and the "ended" signal stream to
// the browser as they happen (see lib/chat-protocol.ts).

import { IMAGE_DATA_URL, LIMITS, type ChatEvent, type ChatRequest, type ChatTurn } from "@/lib/chat-protocol";
import { RESPECT_WARNING, type EndReason } from "@/lib/safety";
import { hasProvider, LlmError, streamCompletion, type ChatMessage } from "@/lib/server/llm";
import { allow, allowFold, allowImage, allowPhoto, endedReason, markEnded } from "@/lib/server/guard";
import { savedAnswer, type SavedReply } from "@/lib/server/saved-answers";
import { runStallion } from "@/lib/server/stallion";
import { foldArgs, foldProtein, proteinLabel } from "@/lib/server/fractal";
import { generateImage, imageArgs, modelLabel } from "@/lib/server/odyssey";
import { systemPrompt } from "@/lib/server/system-prompt";
import { followUpsFor, isEndReason, runTool, toolSchemas } from "@/lib/server/tools";
import { profile } from "@/lib/portfolio";

// The most Vercel's Hobby plan allows: room for a short wait when Groq rate-limits, or for OdysseyXL
// to make an image (lib/ai-config.ts keeps that inside this).
export const maxDuration = 60;

const MAX_ROUNDS = 4;
/** the model announcing it's ending the chat, e.g. "I'm ending this conversation" */
// present or past tense only, so a warning ("I'll end this chat if…") doesn't count
const SAYS_ENDING =
  /\b((i'?m|i am)\s+(now\s+)?(ending|closing)|(i have|i'?ve)\s+(now\s+)?(ended|closed))\s+(this|the|our)\s+(conversation|chat)\b(?!\s+if\b)/i;
/** characters held back before streaming while a tool call might still follow */
const PREAMBLE_HOLD = 160;
// A reply that talks about a card ("the comparison card above") when no tool ran, so there's no card.
const CLAIMS_CARD = /\bcards?\b|side[- ]by[- ]side/i;
const NO_CARD_YET =
  "No tool has run for this answer, so no card is showing, whatever earlier replies say. Call the tool that fits the visitor's latest message now (e.g. compare_projects to compare projects), then answer in 1–2 sentences.";

// used if the model ends the chat without saying anything first
const ENDING_LINE = "I'm ending this conversation. You're welcome to start a new chat if you'd like to ask about Aayan's work.";

// The browser sends the conversation so far. The AI's own past replies are only a sentence or
// two (plus the odd code snippet), so anything far longer was not written by it: cap them, and
// the request as a whole, so a made-up history can't be used to run up token costs.
const MAX_ASSISTANT_CHARS = 2000;
const MAX_BODY_BYTES = 64_000;
// a photo for Stallion can add this much on top
const MAX_PHOTO_BODY_BYTES = MAX_BODY_BYTES + LIMITS.imageChars;

/** Only this site's own pages may use the chat: a browser always says which page a request came
 *  from (Origin), so another website can't spend this site's AI allowance through its visitors. */
function sameOrigin(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (origin) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  // no Origin header: allow only if the browser marks it as coming from this site, or it's
  // not a browser at all (curl and the like can't be stopped this way; the rate limit covers them)
  const site = req.headers.get("sec-fetch-site");
  return !site || site === "same-origin";
}

function parseBody(raw: unknown): ChatRequest | null {
  if (!raw || typeof raw !== "object") return null;
  const { conversationId, messages, live, image } = raw as Record<string, unknown>;
  if (image !== undefined && (typeof image !== "string" || image.length > LIMITS.imageChars || !IMAGE_DATA_URL.test(image))) return null;
  if (typeof conversationId !== "string" || !conversationId || conversationId.length > 64) return null;
  if (!Array.isArray(messages) || messages.length === 0) return null;
  const turns: ChatTurn[] = [];
  for (const m of messages.slice(-LIMITS.historyTurns)) {
    if (!m || typeof m !== "object") return null;
    const { role, content } = m as Record<string, unknown>;
    if ((role !== "user" && role !== "assistant") || typeof content !== "string") return null;
    if (role === "user" && content.length > LIMITS.messageChars) return null;
    if (role === "assistant" && content.length > MAX_ASSISTANT_CHARS * 2) return null;
    const text = content.trim().slice(0, role === "assistant" ? MAX_ASSISTANT_CHARS : LIMITS.messageChars);
    if (text) turns.push({ role, content: text });
  }
  if (turns.at(-1)?.role !== "user") return null;
  return { conversationId, messages: turns, live: live === true, image: image as string | undefined };
}

const NDJSON_HEADERS = {
  "Content-Type": "application/x-ndjson; charset=utf-8",
  "Cache-Control": "no-store",
  "X-Accel-Buffering": "no",
};

/** Plays a saved answer through the same events a live one uses, a few words at a time. */
function replaySaved(saved: SavedReply) {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (e: ChatEvent) => controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
      for (const { id, name, out } of saved.calls) {
        send({ type: "tool_start", id, name, args: out.args, label: out.label, doneLabel: out.doneLabel });
        send({ type: "tool_end", id, meta: out.meta, result: out.result, ms: 0 });
      }
      // written out over about a third of a second, so it reads like a reply rather than a jump
      const words = saved.text.split(/(?<=\s)/);
      for (let i = 0; i < words.length; i += 3) {
        send({ type: "text", delta: words.slice(i, i + 3).join("") });
        await new Promise((r) => setTimeout(r, 25));
      }
      send({ type: "done", followUps: saved.followUps, saved: true });
      controller.close();
    },
  });
}

const errorJson = (status: number, error: string, extra?: Record<string, unknown>) =>
  Response.json({ error, ...extra }, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return errorJson(403, "That message couldn't be sent.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_PHOTO_BODY_BYTES) return errorJson(413, "That message is too long.");

  let body: ChatRequest | null = null;
  try {
    const raw = await req.text();
    // checked again here: the length header is optional and can't be trusted on its own
    if (raw.length <= MAX_PHOTO_BODY_BYTES) body = parseBody(JSON.parse(raw));
    // only a photo may make the request bigger than a plain message
    if (body && !body.image && raw.length > MAX_BODY_BYTES) body = null;
  } catch {}
  if (!body) return errorJson(400, "That message couldn't be sent.");

  const ended = endedReason(body.conversationId);
  if (ended) return errorJson(403, "This chat has ended.", { ended });

  // A suggested question opening a chat: answer from lib/server/saved-answers.ts. It's instant,
  // needs no AI, and so doesn't count towards the visitor's rate limit either.
  const saved = !body.live && !body.image && body.messages.length === 1 ? savedAnswer(body.messages[0].content) : null;
  if (saved) return new Response(replaySaved(saved), { headers: NDJSON_HEADERS });

  const visitor = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
  if (!allow(visitor)) return errorJson(429, "You're sending messages quickly. Give it a minute and try again.");
  if (body.image && !allowPhoto(visitor)) return errorJson(429, "You've sent a lot of photos. Give it a few minutes and try again.");

  if (!hasProvider()) {
    console.error("[chat] no AI provider key is set (GROQ_API_KEY or CLOUDFLARE_API_TOKEN)");
    return errorJson(503, `${profile.agent} isn't set up yet. Please try again later.`);
  }

  const { conversationId, messages, image } = body;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send = (e: ChatEvent) => {
        if (open) controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
      };

      try {
        const convo: ChatMessage[] = [{ role: "system", content: systemPrompt() }, ...messages];
        const used: string[] = [];
        let wroteText = false;
        let lastChar = "";
        let said = "";
        let sentChars = 0; // length of the answer the browser has so far
        let endedWith: EndReason | null = null;
        const seenCalls = new Set<string>(); // name + args of every tool run for this answer
        let toolsOff = false; // set when the model only repeats calls it already made
        let nudged = false; // asked once more because it described a card it never made

        // A photo came with the message: run Stallion on it first, as a step of this answer, so the
        // model writes its reply from what Stallion found. The photo itself never goes to the model.
        if (image) {
          const id = "call_stallion";
          const name = "run_stallion";
          send({ type: "tool_start", id, name, args: {}, label: "Running Stallion", doneLabel: "Ran Stallion" });
          const started = Date.now();
          const { result, forModel, meta } = await runStallion(image, req.signal);
          send({ type: "tool_end", id, meta, result, ms: Date.now() - started });
          convo.push({ role: "assistant", content: null, tool_calls: [{ id, type: "function", function: { name, arguments: "{}" } }] });
          convo.push({ role: "tool", tool_call_id: id, content: JSON.stringify(forModel) });
          used.push(name);
        }

        const emit = (delta: string, first: boolean) => {
          // separate text written before and after a tool round (once, not doubled up)
          if (first && wroteText && lastChar !== "\n") {
            send({ type: "text", delta: "\n\n" });
            sentChars += 2;
          }
          wroteText = true;
          lastChar = delta.at(-1) ?? lastChar;
          said += delta;
          sentChars += delta.length;
          send({ type: "text", delta });
        };

        for (let round = 0; round < MAX_ROUNDS && !endedWith; round++) {
          // last round, or the model is looping on the same calls: no tools, so it has to answer
          const withTools = round < MAX_ROUNDS - 1 && !toolsOff;
          // While tools are on offer, hold the first bit of text back: if a tool call follows,
          // it was a "Let me check…" preamble and is dropped. Real answers outgrow the hold quickly.
          let held = withTools ? "" : null;
          let first = true;
          // where this round's text starts, so text that turns out to be thinking can be taken back
          const start: { chars: number; said: number; wroteText: boolean; lastChar: string } = {
            chars: sentChars,
            said: said.length,
            wroteText,
            lastChar,
          };
          const complete = () =>
            streamCompletion({
              messages: convo,
              tools: withTools ? toolSchemas() : undefined,
              signal: req.signal,
              sessionId: conversationId,
              onText: (delta) => {
                if (held !== null) {
                  held += delta;
                  if (held.length < PREAMBLE_HOLD) return;
                  delta = held;
                  held = null;
                }
                emit(delta, first);
                first = false;
              },
              onReset: () => {
                if (held !== null) {
                  held = ""; // still held back: the browser never saw it
                  return;
                }
                send({ type: "rewind", length: start.chars });
                ({ chars: sentChars, wroteText, lastChar } = start);
                said = said.slice(0, start.said);
                first = true;
              },
            });
          const retry = async (why: string) => {
            console.warn(`[chat] ${why}; retrying the round`);
            held = withTools ? "" : null;
            first = true;
            return complete();
          };
          let result: Awaited<ReturnType<typeof complete>>;
          try {
            result = await complete();
          } catch (err) {
            // The model wrote a tool call Groq couldn't parse. That's usually a one-off, so try once more.
            if (!(err instanceof LlmError && err.code === "tool_use_failed")) throw err;
            result = await retry("tool call failed to parse");
          }
          // An empty reply (no text, no tool calls) is also usually a one-off: try once more
          // rather than leave the visitor with a blank answer.
          if (!result.toolCalls.length && !result.text.trim() && !wroteText) result = await retry("empty reply");
          const { text, toolCalls, promptTokens, cachedTokens, outputTokens, thinkingChars, provider } = result;
          if (process.env.NODE_ENV !== "production") {
            console.log(
              `[chat] round ${round + 1} via ${provider}: ${promptTokens} in (${cachedTokens} cached), ${outputTokens} out` +
                (thinkingChars ? `, ${thinkingChars} chars of thinking` : ""),
            );
          }
          if (toolCalls.length === 0) {
            // Backstop: the reply talks about a card, but no tool ran, so there isn't one. Take the
            // text back and ask once more with a reminder to call the tool.
            if (withTools && !used.length && !nudged && CLAIMS_CARD.test(text)) {
              nudged = true;
              console.warn("[chat] reply mentions a card but no tool ran; asking again");
              if (held === null) {
                send({ type: "rewind", length: start.chars });
                ({ chars: sentChars, wroteText, lastChar } = start);
                said = said.slice(0, start.said);
              }
              convo.push({ role: "system", content: NO_CARD_YET });
              continue;
            }
            if (held) emit(held, first);
            break;
          }

          convo.push({ role: "assistant", content: text || null, tool_calls: toolCalls });
          let fresh = 0;
          for (const call of toolCalls) {
            let args: Record<string, unknown> = {};
            try {
              args = JSON.parse(call.function.arguments || "{}") ?? {};
            } catch {}
            const name = call.function.name;
            const key = name + JSON.stringify(args);
            if (seenCalls.has(key)) {
              // a repeat of an earlier call: don't show it again, just nudge the model to answer
              convo.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ note: "Already done above. Answer the visitor now." }) });
              continue;
            }
            seenCalls.add(key);
            fresh++;
            const started = Date.now();
            // Making an image takes seconds, so the step shows while it runs (other tools are instant).
            if (name === "generate_image") {
              const a = imageArgs(args);
              const label = modelLabel(a.model);
              send({ type: "tool_start", id: call.id, name, args: a, label: `Making an image with ${label}`, doneLabel: `Made an image with ${label}` });
              const { result, forModel, meta } = await generateImage(a, req.signal, allowImage(visitor));
              send({ type: "tool_end", id: call.id, meta, result, ms: Date.now() - started });
              convo.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(forModel) });
              used.push(name);
              continue;
            }
            // Folding takes a few seconds as well. Only a sequence from the visitor's own latest
            // message (or one of FRACTAL's examples) is folded.
            if (name === "fold_protein") {
              const a = foldArgs(args, messages.at(-1)?.content ?? "");
              const label = proteinLabel(a);
              const shown = { ...("sequence" in a && { sequence: a.sequence }), ...(a.name && { name: a.name }) };
              send({ type: "tool_start", id: call.id, name, args: shown, label: `Folding ${label} with FRACTAL`, doneLabel: `Folded ${label} with FRACTAL` });
              const { result, forModel, meta } = await foldProtein(a, req.signal, () => allowFold(visitor));
              send({ type: "tool_end", id: call.id, meta, result, ms: Date.now() - started });
              convo.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(forModel) });
              used.push(name);
              continue;
            }
            const out = runTool(name, args);
            send({ type: "tool_start", id: call.id, name, args: out.args, label: out.label, doneLabel: out.doneLabel });
            send({ type: "tool_end", id: call.id, meta: out.meta, result: out.result, ms: Date.now() - started });
            convo.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(out.result) });
            used.push(name);

            if (name === "end_conversation") {
              const reason = isEndReason(args.reason) ? args.reason : "abuse";
              endedWith = reason;
              markEnded(conversationId, reason);
              console.warn(`[chat] ended ${conversationId}: ${reason}: ${String(args.summary ?? "")}`);
              send({ type: "ended", reason });
            }
          }
          if (fresh === 0) toolsOff = true;
        }

        // Backstop: a second respect warning in one conversation means the visitor kept insulting
        // after the first one, which the rules say ends the chat. Enforced here in case the model doesn't.
        const warned = (t: string) => t.toLowerCase().includes(RESPECT_WARNING.toLowerCase().replace(/\.$/, ""));
        if (!endedWith && warned(said) && messages.some((m) => m.role === "assistant" && warned(m.content))) {
          endedWith = "abuse";
          markEnded(conversationId, endedWith);
          console.warn(`[chat] ended ${conversationId}: abuse (second warning)`);
          send({ type: "ended", reason: endedWith });
        }

        // Backstop: the model said it's ending the chat but didn't call the tool. Hold it to its word.
        if (!endedWith && SAYS_ENDING.test(said)) {
          endedWith = /instruction|prompt|key|safeguard|security|private/i.test(said) ? "security" : "abuse";
          markEnded(conversationId, endedWith);
          console.warn(`[chat] ended ${conversationId}: ${endedWith} (said so without the tool)`);
          send({ type: "ended", reason: endedWith });
        }

        if (endedWith && !wroteText) send({ type: "text", delta: ENDING_LINE });
        send({ type: "done", followUps: endedWith ? [] : followUpsFor(used) });
      } catch (err) {
        if (!req.signal.aborted) {
          console.error("[chat] error", err);
          const status = err instanceof LlmError ? err.status : 500;
          send({
            type: "error",
            message:
              status === 429
                ? `${profile.agent} is busy right now. Please try again in a moment.`
                : "Something went wrong getting an answer. Please try again.",
          });
        }
      } finally {
        open = false;
        try {
          controller.close();
        } catch {}
      }
    },
  });

  return new Response(stream, { headers: NDJSON_HEADERS });
}
