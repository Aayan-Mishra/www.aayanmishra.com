// Runs Stallion, Aayan's fighter-jet detector, on a photo a visitor sent in the chat.
// Stallion is an Ultralytics Platform dedicated endpoint (STALLION in lib/ai-config.ts); the key
// comes from STALLION_API_KEY. The photo goes straight to Stallion and is never stored here.

import "server-only";
import { STALLION } from "../ai-config";
import type { Detection, StallionResult } from "../chat-protocol";

type Failure = "not_connected" | "bad_image" | "timeout" | "busy" | "failed";

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Sends the photo to Stallion. Returns its detections, or why it couldn't run. */
async function predict(dataUrl: string, signal: AbortSignal): Promise<Exclude<StallionResult, { error: string }> | { error: Failure }> {
  const key = process.env.STALLION_API_KEY;
  if (!key) return { error: "not_connected" };
  const m = /^data:(image\/(jpeg|png|webp));base64,(.+)$/.exec(dataUrl);
  if (!m) return { error: "bad_image" };

  const form = new FormData();
  form.append("file", new Blob([Buffer.from(m[3], "base64")], { type: m[1] }), `photo.${m[2]}`);
  form.append("conf", String(STALLION.conf));
  form.append("normalize", "true");
  form.append("decimals", "4");

  const timeout = AbortSignal.timeout(STALLION.timeoutMs);
  let res: Response;
  try {
    res = await fetch(`${STALLION.url}/predict`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}` },
      body: form,
      signal: AbortSignal.any([signal, timeout]),
    });
  } catch {
    return { error: timeout.aborted ? "timeout" : "failed" };
  }
  if (!res.ok) {
    console.error(`[stallion] HTTP ${res.status}`);
    if (res.status === 401 || res.status === 403) return { error: "not_connected" };
    if (res.status === 429) return { error: "busy" };
    if (res.status === 400 || res.status === 413 || res.status === 422) return { error: "bad_image" };
    return { error: "failed" };
  }

  // { images: [{ shape: [h, w], results: [{ name, confidence, box: { x1, y1, x2, y2 } }], speed }] }
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  const image = (Array.isArray(json?.images) ? json.images[0] : json) as Record<string, unknown> | null;
  const shape = Array.isArray(image?.shape) ? image.shape : [];
  const height = num(shape[0]) ?? 0;
  const width = num(shape[1]) ?? 0;
  const results = Array.isArray(image?.results) ? image.results : [];
  const detections: Detection[] = [];
  for (const r of results as Record<string, unknown>[]) {
    const b = (r?.box ?? {}) as Record<string, unknown>;
    let [x1, y1, x2, y2] = [num(b.x1), num(b.y1), num(b.x2), num(b.y2)];
    const confidence = num(r?.confidence);
    if (x1 === null || y1 === null || x2 === null || y2 === null || confidence === null) continue;
    // asked for fractions, but convert pixels in case they come back that way
    if (Math.max(x1, y1, x2, y2) > 1.5 && width && height) [x1, y1, x2, y2] = [x1 / width, y1 / height, x2 / width, y2 / height];
    detections.push({
      label: typeof r.name === "string" && r.name ? r.name.slice(0, 40) : "object",
      confidence: Math.round(confidence * 1000) / 1000,
      box: [clamp01(x1), clamp01(y1), clamp01(x2), clamp01(y2)],
    });
  }
  detections.sort((a, b) => b.confidence - a.confidence);
  const speed = (image?.speed ?? {}) as Record<string, unknown>;
  return { model: STALLION.model, detections: detections.slice(0, 20), width, height, inferenceMs: num(speed.inference) };
}

const FAILURES: Record<Failure, string> = {
  not_connected: "Stallion isn't connected on this site yet, so it couldn't look at the photo.",
  bad_image: "Stallion couldn't read that photo. A JPEG or PNG usually works.",
  timeout: "Stallion took too long to answer; it may have been starting up. Trying again in a moment usually works.",
  busy: "Stallion is busy right now. Trying again in a moment usually works.",
  failed: "Stallion couldn't run on the photo just now.",
};

/** Where a box sits, in words, so the reply can say which jet is which without seeing the photo. */
function where([x1, y1, x2, y2]: Detection["box"]) {
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const h = cx < 0.36 ? "left" : cx > 0.64 ? "right" : "centre";
  const v = cy < 0.36 ? "top" : cy > 0.64 ? "bottom" : "middle";
  const area = Math.round((x2 - x1) * (y2 - y1) * 100);
  const pos = v === "middle" ? (h === "centre" ? "centre" : h) : h === "centre" ? v : `${v} ${h}`;
  return `${pos}, about ${Math.max(1, area)}% of the photo`;
}

/** Runs Stallion and returns the step's result (for the card), what the model reads, and the step's note. */
export async function runStallion(dataUrl: string, signal: AbortSignal) {
  const out = await predict(dataUrl, signal);
  if ("error" in out) {
    return { result: { error: out.error } as StallionResult, forModel: { error: FAILURES[out.error] }, meta: "Couldn't run" };
  }
  const n = out.detections.length;
  return {
    result: out as StallionResult,
    forModel: {
      model: out.model,
      note: "An early model, still in development. Each label is the aircraft type Stallion thinks it is (e.g. F18 is an F/A-18). You can't see the photo: you only know what Stallion found.",
      found: n,
      detections: out.detections.map((d) => ({ label: d.label, confidence: `${Math.round(d.confidence * 100)}%`, where: where(d.box) })),
    },
    meta: n ? `${n} found` : "None found",
  };
}
