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
  /** a queue and the image itself can take a while, but the whole answer has to fit in the chat
   *  route's 60 seconds (Vercel Hobby's limit), with time left for Bloom's reply */
  timeoutMs: 42_000,
} as const;

// FRACTAL, Aayan's protein structure predictor, for "fold ubiquitin" or a pasted sequence
// (lib/server/fractal.ts). It runs in a Hugging Face ZeroGPU Space (spaces/fractal); FRACTAL_SPACE_URL
// turns it on, and HF_TOKEN (shared with OdysseyXL) makes its GPU time count against that account.
export const FRACTAL = {
  /** a fold takes a few seconds, plus any wait for a GPU; kept inside the chat route's 60 seconds */
  timeoutMs: 40_000,
} as const;
