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
