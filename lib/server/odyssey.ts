// Makes images with OdysseyXL, Aayan's SDXL fine-tune, through its Hugging Face ZeroGPU Space
// (spaces/odysseyxl/app.py). The image comes back as a data URL and goes only to the browser.

import { ODYSSEY } from "../ai-config";
import { callSpace, type GradioFailure } from "./gradio";

export type Aspect = "square" | "portrait" | "landscape";
export type ImageArgs = { prompt: string; aspect: Aspect; model?: string };

/** What a generate_image step sends the browser. */
export type GeneratedImage =
  | { image: string; model: string; prompt: string; seed: number; width: number; height: number; seconds: number }
  | { error: string };

type Failure = GradioFailure | "unsafe" | "bad_request" | "limited";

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

async function generate(a: ImageArgs, signal: AbortSignal): Promise<Exclude<GeneratedImage, { error: string }> | { error: Failure; message?: string }> {
  if (!process.env.ODYSSEY_SPACE_URL) return { error: "not_connected" };
  if (!a.prompt) return { error: "bad_request", message: "There was no prompt to draw." };
  const called = await callSpace(process.env.ODYSSEY_SPACE_URL, "generate", [a.prompt, a.model ?? "", "", a.aspect, 0, 0, -1], {
    signal,
    timeoutMs: ODYSSEY.timeoutMs,
    tag: "odyssey",
  });
  if ("error" in called) return called;

  const out = called.output as Record<string, unknown> | undefined;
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
