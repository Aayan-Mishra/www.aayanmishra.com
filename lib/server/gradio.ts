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

/**
 * Runs `api` on the Space at `base` with `data` as its inputs, and returns its first output.
 * `tag` names the Space in the server log.
 */
export async function callSpace(
  base: string | undefined,
  api: string,
  data: unknown[],
  { signal, timeoutMs, tag }: { signal: AbortSignal; timeoutMs: number; tag: string },
): Promise<{ output: unknown } | { error: GradioFailure }> {
  base = base?.replace(/\/+$/, "");
  if (!base) return { error: "not_connected" };
  const token = process.env.HF_TOKEN;
  const headers: Record<string, string> = { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) };
  const timeout = AbortSignal.timeout(timeoutMs);
  const sig = AbortSignal.any([signal, timeout]);

  try {
    const start = await fetch(`${base}/gradio_api/call/${api}`, { method: "POST", headers, body: JSON.stringify({ data }), signal: sig });
    if (!start.ok) {
      console.error(`[${tag}] start: HTTP ${start.status}`);
      if (start.status === 401 || start.status === 403 || start.status === 404) return { error: "not_connected" };
      if (start.status === 429) return { error: "busy" };
      return { error: "failed" };
    }
    const { event_id } = (await start.json()) as { event_id?: string };
    if (!event_id) return { error: "failed" };

    const res = await fetch(`${base}/gradio_api/call/${api}/${encodeURIComponent(event_id)}`, { headers, signal: sig });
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
