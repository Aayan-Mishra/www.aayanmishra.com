// Calls an endpoint on one of Aayan's Hugging Face Spaces (spaces/*/app.py) through Gradio's HTTP API.
// It takes two steps: start the job, then read its result as server-sent events. HF_TOKEN, when set,
// makes the GPU time count against that account's ZeroGPU allowance instead of an anonymous one.

import "server-only";

export type GradioFailure = "not_connected" | "busy" | "quota" | "timeout" | "failed";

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

/** `token`: the Hugging Face token whose GPU time pays for the call; HF_TOKEN if it isn't given. */
type Options = { signal: AbortSignal; timeoutMs: number; tag: string; token?: string };

/** Queues `api` on the Space and returns the job's event id. Reading its result is a second request. */
async function start(
  base: string,
  api: string,
  data: unknown[],
  headers: Record<string, string>,
  signal: AbortSignal,
  tag: string,
): Promise<{ eventId: string } | { error: GradioFailure }> {
  const res = await fetch(`${base}/gradio_api/call/${api}`, { method: "POST", headers, body: JSON.stringify({ data }), signal });
  if (!res.ok) {
    console.error(`[${tag}] start: HTTP ${res.status}`);
    if (res.status === 401 || res.status === 403 || res.status === 404) return { error: "not_connected" };
    if (res.status === 429 || res.status === 503) return { error: "busy" };
    return { error: "failed" };
  }
  const { event_id } = (await res.json()) as { event_id?: string };
  return event_id ? { eventId: event_id } : { error: "failed" };
}

function setup(base: string | undefined, { signal, timeoutMs, token = process.env.HF_TOKEN }: Options) {
  base = base?.replace(/\/+$/, "");
  const headers: Record<string, string> = { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) };
  const timeout = AbortSignal.timeout(timeoutMs);
  return { base, headers, timeout, sig: AbortSignal.any([signal, timeout]) };
}

/**
 * Runs `api` on the Space at `base` with `data` as its inputs, and returns its first output.
 * `tag` names the Space in the server log.
 */
export async function callSpace(
  base: string | undefined,
  api: string,
  data: unknown[],
  options: Options,
): Promise<{ output: unknown } | { error: GradioFailure }> {
  const { base: url, headers, timeout, sig } = setup(base, options);
  if (!url) return { error: "not_connected" };
  const { tag } = options;

  try {
    const started = await start(url, api, data, headers, sig, tag);
    if ("error" in started) return started;

    const res = await fetch(`${url}/gradio_api/call/${api}/${encodeURIComponent(started.eventId)}`, { headers, signal: sig });
    if (!res.ok || !res.body) return { error: "failed" };
    const { event, data: out } = await readEvents(res);

    if (event === "error") {
      let message = "";
      try {
        message = String(JSON.parse(out) ?? "");
      } catch {
        message = out;
      }
      console.error(`[${tag}] job failed: ${message.slice(0, 200)}`);
      if (/quota|exceeded|ZeroGPU/i.test(message)) return { error: "quota" };
      if (/queue.*full|too many/i.test(message)) return { error: "busy" };
      return { error: "failed" };
    }
    return { output: (JSON.parse(out) as unknown[])[0] };
  } catch {
    return { error: timeout.aborted ? "timeout" : "failed" };
  }
}

/** Downloads a file a Space serves (`/gradio_api/file=...`), with the token: Odyssey Pro's Space is private. */
export async function fetchSpaceFile(
  base: string | undefined,
  path: string,
  options: Options & { maxBytes: number },
): Promise<{ bytes: ArrayBuffer } | { error: GradioFailure | "gone" }> {
  const { base: url, headers, timeout, sig } = setup(base, options);
  if (!url) return { error: "not_connected" };
  try {
    const res = await fetch(`${url}${path}`, { headers: { Authorization: headers.Authorization ?? "" }, signal: sig });
    if (res.status === 404 || res.status === 403) return { error: "gone" };
    if (!res.ok) return { error: "failed" };
    if (Number(res.headers.get("content-length") ?? 0) > options.maxBytes) return { error: "failed" };
    const bytes = await res.arrayBuffer();
    return bytes.byteLength > options.maxBytes ? { error: "failed" } : { bytes };
  } catch {
    return { error: timeout.aborted ? "timeout" : "failed" };
  }
}

/** Uploads a file to a Space for a later call to use, and returns the path Gradio keeps it at. */
export async function uploadToSpace(
  base: string | undefined,
  bytes: ArrayBuffer,
  name: string,
  type: string,
  options: Options,
): Promise<{ path: string } | { error: GradioFailure }> {
  const { base: url, headers, timeout, sig } = setup(base, options);
  if (!url) return { error: "not_connected" };
  try {
    const form = new FormData();
    form.append("files", new Blob([bytes], { type }), name);
    const res = await fetch(`${url}/gradio_api/upload`, {
      method: "POST",
      headers: { ...(headers.Authorization && { Authorization: headers.Authorization }) },
      body: form,
      signal: sig,
    });
    if (!res.ok) {
      console.error(`[${options.tag}] upload: HTTP ${res.status}`);
      return { error: res.status === 401 || res.status === 403 || res.status === 404 ? "not_connected" : "failed" };
    }
    const paths = (await res.json()) as unknown;
    const path = Array.isArray(paths) && typeof paths[0] === "string" ? paths[0] : "";
    return path ? { path } : { error: "failed" };
  } catch {
    return { error: timeout.aborted ? "timeout" : "failed" };
  }
}

/**
 * Queues `api` on the Space and returns without waiting for it, for jobs that outlast a request
 * (Odyssey Pro's videos): the Space keeps the result for another call to collect. Never read the
 * job's own result stream: Gradio drops a job whose reader goes away.
 */
export async function startSpaceJob(
  base: string | undefined,
  api: string,
  data: unknown[],
  options: Options,
): Promise<{ queued: true } | { error: GradioFailure }> {
  const { base: url, headers, timeout, sig } = setup(base, options);
  if (!url) return { error: "not_connected" };
  try {
    const started = await start(url, api, data, headers, sig, options.tag);
    return "error" in started ? started : { queued: true };
  } catch {
    return { error: timeout.aborted ? "timeout" : "failed" };
  }
}

/**
 * Runs `api`, an endpoint that streams, and yields each value it sends as it arrives. The last one is
 * yielded once, though Gradio repeats it when it completes. Stop reading (or abort `signal`) and Gradio stops
 * the endpoint, which frees its GPU.
 */
export async function* streamSpace(base: string | undefined, api: string, data: unknown[], options: Options): AsyncGenerator<{ value: unknown } | { error: GradioFailure }> {
  const { base: url, headers, timeout, sig } = setup(base, options);
  if (!url) return yield { error: "not_connected" };
  let reader: ReadableStreamDefaultReader<string> | undefined;
  try {
    const started = await start(url, api, data, headers, sig, options.tag);
    if ("error" in started) return yield started;
    const res = await fetch(`${url}/gradio_api/call/${api}/${encodeURIComponent(started.eventId)}`, { headers, signal: sig });
    if (!res.ok || !res.body) return yield { error: "failed" };
    reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (value) buf += value;
      let cut: number;
      while ((cut = buf.indexOf("\n\n")) >= 0) {
        const block = buf.slice(0, cut);
        buf = buf.slice(cut + 2);
        const event = block.match(/^event: ?(.*)$/m)?.[1]?.trim();
        const line = block.match(/^data: ?(.*)$/m)?.[1] ?? "";
        if (event === "generating") yield { value: (JSON.parse(line) as unknown[])[0] };
        if (event === "complete") return;
        if (event === "error") {
          console.error(`[${options.tag}] stream failed: ${line.slice(0, 200)}`);
          return yield { error: /quota|exceeded|ZeroGPU/i.test(line) ? "quota" : "failed" };
        }
      }
      if (done) return yield { error: "failed" };
    }
  } catch (e) {
    if (!sig.aborted) console.error(`[${options.tag}] stream: ${e instanceof Error ? e.message : "failed"}`);
    yield { error: timeout.aborted ? "timeout" : "failed" };
  } finally {
    void reader?.cancel().catch(() => {});
  }
}
