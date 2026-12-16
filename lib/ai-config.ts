// AI settings for the chat (used by app/api/chat/route.ts via lib/server/llm.ts).
// Keys come from environment variables; see .env.example.
//
// Providers are tried in this order:
//   1. Groq, running Qwen 3.8 27B: fastest. Free plan: about 200K tokens a day and 8K a minute.
//   2. Cloudflare Workers AI, running GLM-4.7 Flash: used when Groq is rate-limited or down.
//      Free plan: 10,000 "Neurons" a day (reset 00:00 UTC), roughly 370 answers with this model.
//      ("@cf/qwen/qwen3.8-27b" also works here: same model as Groq, but only ~55-80 answers a day.)
// Either one can be left out by not setting its key.

export const MODELS = {
  groq: "qwen/qwen3.8-27b",
  cloudflare: "@cf/zai-org/glm-4.7-flash",
} as const;

// Stallion, Aayan's fighter-jet detector, for photos visitors send in the chat (lib/server/stallion.ts).
// It's an Ultralytics Platform dedicated endpoint in Sydney. The key comes from STALLION_API_KEY;
// without it, photos get a "not connected yet" reply.
export const STALLION = {
  url: "https://predict-6b1dbdeb665ae94dac544f9e-dproatj77a-ts.a.run.app",
  model: "Stallion v1.1.0",
  /** detections below this confidence are dropped */
  conf: 0.25,
  /** a sleeping endpoint can take a while to wake */
  timeoutMs: 40_000,
} as const;

// OdysseyXL, Aayan's image model, for "make me an image of…" (lib/server/odyssey.ts). It runs in a
// Hugging Face ZeroGPU Space (spaces/odysseyxl). ODYSSEY_SPACE_URL turns it on, e.g.
// https://aayanmishra-ml-odysseyxl.hf.space; HF_TOKEN makes its GPU time count against that account.
export const ODYSSEY = {
  /** an image is one request to app/api/odyssey, inside that route's 60 seconds (Vercel Hobby's limit) */
  timeoutMs: 55_000,
} as const;

// Odyssey Pro (alpha), the other mode visitors can pick in the image card (lib/server/odyssey.ts):
// Qwen4 plans an image or a short video and MiniMax H3 makes it, in a Hugging Face ZeroGPU Space
// (spaces/odyssey-pro). ODYSSEY_PRO_SPACE_URL turns it on; it uses HF_TOKEN too. A video takes
// minutes, so the Space runs each one as a job, and the card checks on it every few seconds.
/** 2K upscaling of Odyssey Pro's videos, on the OdysseyXL Space (spaces/odysseyxl/upscaler.py) */
export const ODYSSEY_UPSCALE = {
  /** fetching the clip from the Odyssey Pro Space, then uploading it: about 5 MB each way */
  fetchTimeoutMs: 20_000,
  uploadTimeoutMs: 20_000,
  /** starting the job only queues it */
  startTimeoutMs: 15_000,
  pollTimeoutMs: 25_000,
  /** how long the ticket to upscale a finished clip lasts, and how long a job can be checked on */
  ticketTtlMs: 30 * 60_000,
  jobTtlMs: 60 * 60_000,
  /** the biggest clip passed on */
  maxBytes: 25 * 2 ** 20,
  /** fetching a finished 2K clip for the Playground's Library, and the biggest one kept (Supabase
   *  Storage takes files up to 50 MB) */
  keepTimeoutMs: 40_000,
  keepMaxBytes: 48 * 2 ** 20,
  /** how long a finished 2K clip can be played through the site (the Space keeps it for a day), and the
   *  most one request for part of it may take */
  videoTtlMs: 24 * 60 * 60_000,
  streamTimeoutMs: 55_000,
} as const;

export const ODYSSEY_PRO = {
  /** starting a job only queues it, unless the Space has to wake up first */
  startTimeoutMs: 25_000,
  /** each check on a job: the Space answers from memory */
  pollTimeoutMs: 25_000,
  /** how long a job can be checked on; the Space keeps it for 30 minutes */
  jobTtlMs: 30 * 60_000,
  /** fetching a picture's 16 MP original for the Playground's Library (a few MB) */
  fullTimeoutMs: 20_000,
  fullMaxBytes: 40 * 2 ** 20,
} as const;
