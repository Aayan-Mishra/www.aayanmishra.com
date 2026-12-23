---
title: OdysseyXL
emoji: 🏔️
colorFrom: gray
colorTo: blue
sdk: gradio
sdk_version: 6.33.0
python_version: "3.12"
app_file: app.py
pinned: false
startup_duration_timeout: 1h
short_description: OdysseyXL 3.0, and an API for Athena and Atlas
models:
  - aayanmishra-ml/OdysseyXL-V2
  - aayanmishra-ml/Athena-3-14B
  - aayanmishra-ml/Atlas-Flash-7B-Preview
  - aayanmishra-ml/Atlas-Pro-7B-Preview-GGUF
  - Efficient-Large-Model/Open-H3-Regenerate-2K-IC
# Downloaded when the Space is built, so restarts don't wait on OdysseyXL's weights. (Only the big
# files: the configs are fetched at startup.) The language models (about 53 GB, llm/store.py) download in the
# background after startup instead, so OdysseyXL never waits on them.
preload_from_hub:
  - aayanmishra-ml/OdysseyXL-V2 unet/diffusion_pytorch_model.safetensors,text_encoder/model.safetensors,text_encoder_2/model.safetensors
  - madebyollin/sdxl-vae-fp16-fix diffusion_pytorch_model.safetensors,config.json
  - Falconsai/nsfw_image_detection model.safetensors,config.json,preprocessor_config.json
---

# OdysseyXL

OdysseyXL 3.0, my SDXL fine-tune for photorealism, and an API for my language models, Athena and Atlas, on
ZeroGPU. The page is a demo of OdysseyXL; `app.py` also serves the JSON API that
[aayanmishra.com](https://www.aayanmishra.com) uses. It can upscale video to 2K as well, with NVIDIA's
[Open-H3-Regenerate-2K-IC](https://nvlabs.github.io/Sana/Open-H3-Regenerate-2K/#ic), but that's switched off
(see below).

## Setting it up

1. Create a Gradio Space and upload everything in this folder.
2. In **Settings → Space hardware**, choose **ZeroGPU** (needs a PRO account or an organization).
3. After each start, the language models download in the background (about 53 GB).
   `/gradio_api/call/chat_models` says which are ready; images work meanwhile.

The Space's variables, all optional:

- `UPSCALER_DOWNLOAD`: `on` to use the 2K upscaler. It needs about 125 GB, and the disk doesn't hold that and
  the language models, so this **switches the language models off**.
- `UPSCALE_SECONDS` (900): the most an upscale may take. ZeroGPU books it in full on its biggest GPU, which
  counts double against the daily allowance.

## Adding a language model

Add an entry to [`llms.json`](llms.json) and push. Nothing in the code is specific to one architecture: the
model's class comes from its `config.json`, and the chat format from its own chat template.

```json
{
  "id": "my-model-8b",
  "name": "My Model 8B",
  "repo": "aayanmishra-ml/My-Model-8B",
  "revision": "the full commit id, so a later push can't change what's served"
}
```

| Setting | What it's for |
|---|---|
| `file` | A GGUF file in the repo. It runs in llama.cpp; without one, the repo runs in Transformers |
| `reasoning` | What the model writes around its thinking, such as `["<think>", "</think>"]` |
| `tools` | Tools it can use while it writes: `["calculator"]`. Its chat template has to know about tools |
| `tool_call` | What the model writes around a call to one, if it isn't `["<tool_call>", "</tool_call>"]` |
| `system` | The system message for a chat that doesn't start with its own |
| `context`, `max_output` | The most tokens for a whole conversation (8192), and for one reply (4096) |
| `defaults` | Its own `temperature`, `top_p`, `top_k` and `repetition_penalty` |
| `gpu` | `large` (48 GB) or `xlarge` (96 GB, which uses GPU time twice as fast) |
| `dtype` | `bfloat16` unless it says otherwise |
| `custom_code` | `true` runs modelling code from the repo, for an architecture Transformers doesn't have yet |
| `load_seconds`, `tokens_per_second` | Cautious guesses, for how much GPU time to book |

An entry with a mistake in it, or a repo with weight files missing, is left out and logged; the others carry
on. An engine other than Transformers and llama.cpp is one more class in `llm/runtimes.py`.

## API

Send `Authorization: Bearer hf_...` with each request, so GPU time comes out of that account's
ZeroGPU allowance rather than an anonymous one.

```bash
curl -s -X POST https://<owner>-<space>.hf.space/gradio_api/call/generate \
  -H "Authorization: Bearer $HF_TOKEN" -H "Content-Type: application/json" \
  -d '{"data": ["A lighthouse at dusk, long exposure", "3.0", "", "landscape", 0, 0, -1]}'
# -> {"event_id": "..."}

curl -sN https://<owner>-<space>.hf.space/gradio_api/call/generate/<event_id> \
  -H "Authorization: Bearer $HF_TOKEN"
# event: complete
# data: [{"image": "data:image/webp;base64,...", "model": {"id": "odysseyxl-3.0", ...}, "seed": 42, ...}]
```

The inputs, in order: `prompt`, `model` (ignored: only OdysseyXL 3.0 is here now),
`negative_prompt` (added to a built-in one), `aspect` (`square`, `portrait` or `landscape`),
`steps` and `guidance` (0 for the model's defaults) and `seed` (-1 for random). A refused
request completes with `{"error": "unsafe_prompt" | "unsafe_image" | "bad_request", "message": ...}`.

`/gradio_api/call/models` (with `{"data": []}`) lists the model and its defaults.

### Language models

`chat` takes one object, shaped like OpenAI's chat completions, and streams its reply:

```bash
curl -s -X POST https://<owner>-<space>.hf.space/gradio_api/call/chat \
  -H "Authorization: Bearer $HF_TOKEN" -H "Content-Type: application/json" \
  -d '{"data": [{"model": "atlas-flash-7b", "messages": [{"role": "user", "content": "What is 12 × 13?"}]}]}'
# -> {"event_id": "..."}

curl -sN https://<owner>-<space>.hf.space/gradio_api/call/chat/<event_id> -H "Authorization: Bearer $HF_TOKEN"
# event: generating
# data: [{"type": "reasoning", "text": "Okay, so"}]
# ...
# event: complete
# data: [{"type": "done", "finish": "stop", "message": {"role": "assistant", "content": "156", ...}, ...}]
```

`max_tokens`, `temperature`, `top_p`, `top_k`, `repetition_penalty`, `seed` and `stop` are optional. The top of
[`llm/service.py`](llm/service.py) lists every event and error. `chat_models` lists the models, their
settings and whether each is ready.

A model with `tools` uses them by itself, in the middle of its reply and in the same turn on the GPU. Each use is
an event of its own, and they're all listed again in `done`:

```json
{"type": "tool", "name": "calculator", "input": {"expression": "17 * 24"}, "output": "408", "ok": true}
```

Send `"tools": []` for a reply without them. The calculator ([`llm/calculator.py`](llm/calculator.py)) has its own
small parser and never runs what a model writes as code. To add a tool, see [`llm/tools.py`](llm/tools.py).

### 2K upscaling

Off unless `UPSCALER_DOWNLOAD` is `on`. It's a job that runs for several minutes: upload the MP4
(`/gradio_api/upload`), start it with `/gradio_api/call/upscale_start` (`[video, prompt, seed, job]`, where
`job` is 32 hex characters you choose), and collect it with `/gradio_api/call/upscale_result` (`[job]`). See
the top of `app.py`.

## Safety

Prompts with explicit words are refused before any GPU time is spent, and every image is
checked with [Falconsai/nsfw_image_detection](https://huggingface.co/Falconsai/nsfw_image_detection)
before it's returned.

The language models' replies aren't filtered. Whatever calls the API should decide what to show.
