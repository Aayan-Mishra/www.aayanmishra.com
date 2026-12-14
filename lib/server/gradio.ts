// Calls an endpoint on one of Aayan's Hugging Face Spaces (spaces/*/app.py) through Gradio's HTTP API.
// It takes two steps: start the job, then read its result as server-sent events. HF_TOKEN, when set,
// makes the GPU time count against that account's ZeroGPU allowance instead of an anonymous one.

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

type Options = { signal: AbortSignal; timeoutMs: number; tag: string };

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

function setup(base: string | undefined, { signal, timeoutMs }: Options) {
  base = base?.replace(/\/+$/, "");
  const token = process.env.HF_TOKEN;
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
