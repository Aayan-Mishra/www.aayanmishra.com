// Makes images with OdysseyXL, Aayan's SDXL fine-tune, through its Hugging Face ZeroGPU Space
// (spaces/odysseyxl/app.py). Gradio's HTTP API takes two steps: start the job, then read its
// result as server-sent events. The image comes back as a data URL and goes only to the browser.

import { ODYSSEY } from "../ai-config";

export type Aspect = "square" | "portrait" | "landscape";
export type ImageArgs = { prompt: string; aspect: Aspect; model?: string };

/** What a generate_image step sends the browser. */
export type GeneratedImage =
  | { image: string; model: string; prompt: string; seed: number; width: number; height: number; seconds: number }
  | { error: string };

type Failure = "not_connected" | "unsafe" | "bad_request" | "quota" | "busy" | "timeout" | "failed" | "limited";

export const odysseyReady = () => !!process.env.ODYSSEY_SPACE_URL;

const ASPECTS: Aspect[] = ["square", "portrait", "landscape"];

/** The tool's arguments, cleaned up: a prompt of sensible length, a known shape, a short model name. */
export function imageArgs(args: Record<string, unknown>): ImageArgs {
  const prompt = typeof args.prompt === "string" ? args.prompt.replace(/\s+/g, " ").trim().slice(0, 500) : "";
  const aspect = ASPECTS.includes(args.aspect as Aspect) ? (args.aspect as Aspect) : "square";
  const model = typeof args.model === "string" && args.model.trim() ? args.model.trim().slice(0, 40) : undefined;
  return { prompt, aspect, ...(model && { model }) };
}

/** The version for the step's label: "OdysseyXL 2.0" when one was asked for. */
export const modelLabel = (model?: string) => {
  const v = model?.match(/\d+(?:\.\d+)?/)?.[0];
  return v ? `OdysseyXL ${v.includes(".") ? v : `${v}.0`}` : "OdysseyXL";
};

/** Reads server-sent events until the job completes or fails. */
async function readEvents(res: Response): Promise<{ event: string; data: string }> {
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (value) buf += value;
    let cut: number;
    while ((cut = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, cut);
      buf = buf.slice(cut + 2);
      const event = block.match(/^event: ?(.*)$/m)?.[1]?.trim() ?? "";
      const data = [...block.matchAll(/^data: ?(.*)$/gm)].map((m) => m[1]).join("\n");
      if (event === "complete" || event === "error") {
        void reader.cancel().catch(() => {});
        return { event, data };
      }
    }
    if (done) return { event: "error", data: "" };
  }
}

async function generate(a: ImageArgs, signal: AbortSignal): Promise<Exclude<GeneratedImage, { error: string }> | { error: Failure; message?: string }> {
  const base = process.env.ODYSSEY_SPACE_URL?.replace(/\/+$/, "");
  if (!base) return { error: "not_connected" };
  if (!a.prompt) return { error: "bad_request", message: "There was no prompt to draw." };
  const token = process.env.HF_TOKEN;
  const headers: Record<string, string> = { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) };
  const timeout = AbortSignal.timeout(ODYSSEY.timeoutMs);
  const sig = AbortSignal.any([signal, timeout]);

  try {
    const start = await fetch(`${base}/gradio_api/call/generate`, {
      method: "POST",
      headers,
      body: JSON.stringify({ data: [a.prompt, a.model ?? "", "", a.aspect, 0, 0, -1] }),
      signal: sig,
    });
    if (!start.ok) {
      console.error(`[odyssey] start: HTTP ${start.status}`);
      if (start.status === 401 || start.status === 403 || start.status === 404) return { error: "not_connected" };
      if (start.status === 429) return { error: "busy" };
      return { error: "failed" };
    }
    const { event_id } = (await start.json()) as { event_id?: string };
    if (!event_id) return { error: "failed" };

    const res = await fetch(`${base}/gradio_api/call/generate/${encodeURIComponent(event_id)}`, { headers, signal: sig });
    if (!res.ok || !res.body) return { error: "failed" };
    const { event, data } = await readEvents(res);

    if (event === "error") {
      let message = "";
      try {
        message = String(JSON.parse(data) ?? "");
      } catch {
        message = data;
      }
      console.error(`[odyssey] job failed: ${message.slice(0, 200)}`);
      if (/quota|exceeded|ZeroGPU/i.test(message)) return { error: "quota" };
      if (/queue.*full|too many/i.test(message)) return { error: "busy" };
      return { error: "failed" };
    }

    const out = (JSON.parse(data) as unknown[])[0] as Record<string, unknown> | undefined;
    if (!out || typeof out !== "object") return { error: "failed" };
    if (typeof out.error === "string") {
      return { error: out.error.startsWith("unsafe") ? "unsafe" : "bad_request", message: typeof out.message === "string" ? out.message : undefined };
    }
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
    const model = (out.model ?? {}) as Record<string, unknown>;
    if (typeof out.image !== "string" || !/^data:image\/(webp|png|jpeg);base64,/.test(out.image)) return { error: "failed" };
    return {
      image: out.image,
      model: typeof model.name === "string" ? model.name : "OdysseyXL",
      prompt: typeof out.prompt === "string" ? out.prompt : a.prompt,
      seed: num(out.seed),
      width: num(out.width),
      height: num(out.height),
      seconds: num(out.seconds),
    };
  } catch {
    return { error: timeout.aborted ? "timeout" : "failed" };
  }
}

const FAILURES: Record<Failure, string> = {
  not_connected: "OdysseyXL isn't connected on this site yet, so no image was made.",
  unsafe: "OdysseyXL's safety check refused that, so no image was made. Offer to make something else.",
  bad_request: "OdysseyXL couldn't make that image.",
  quota: "OdysseyXL is out of GPU time for today. Suggest trying again tomorrow.",
  busy: "OdysseyXL is busy right now. Trying again in a minute usually works.",
  timeout: "OdysseyXL took too long; it may have been starting up. Trying again in a minute usually works.",
  failed: "OdysseyXL couldn't make an image just now.",
  limited: "The visitor you're talking to has asked for several images in the last few minutes. Tell them they can make more in a few minutes.",
};

/** Runs the tool: the step's result (with the image, for the card), what the model reads, and the step's note. */
export async function generateImage(a: ImageArgs, signal: AbortSignal, allowed: boolean) {
  const out = allowed ? await generate(a, signal) : ({ error: "limited" } as const);
  if ("error" in out) {
    const message = "message" in out && out.message ? ` (${out.message})` : "";
    return { result: { error: out.error } as GeneratedImage, forModel: { error: FAILURES[out.error] + message }, meta: "Couldn't make it" };
  }
  return {
    result: out as GeneratedImage,
    forModel: {
      made: true,
      model: out.model,
      prompt: out.prompt,
      size: `${out.width}×${out.height}`,
      note: "The visitor sees the image in a card. You can't see it, so don't describe details beyond the prompt.",
    },
    meta: out.seconds ? `${out.seconds.toFixed(1)}s` : "Done",
  };
}
