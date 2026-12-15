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
short_description: OdysseyXL 3.0, and 2K upscaling for Odyssey Pro's videos
models:
  - aayanmishra-ml/OdysseyXL-V2
  - Efficient-Large-Model/Open-H3-Regenerate-2K-IC
# Downloaded when the Space is built, so restarts don't wait on OdysseyXL's weights. (Only the big
# files: the configs are fetched at startup.) The upscaler's ~125 GB download in the background after
# startup instead (upscaler.py), so OdysseyXL never waits on it.
preload_from_hub:
  - aayanmishra-ml/OdysseyXL-V2 unet/diffusion_pytorch_model.safetensors,text_encoder/model.safetensors,text_encoder_2/model.safetensors
  - madebyollin/sdxl-vae-fp16-fix diffusion_pytorch_model.safetensors,config.json
  - Falconsai/nsfw_image_detection model.safetensors,config.json,preprocessor_config.json
---

# OdysseyXL

OdysseyXL 3.0, my SDXL fine-tune for photorealism, and 2K upscaling for Odyssey Pro's videos with
NVIDIA's [Open-H3-Regenerate-2K-IC](https://nvlabs.github.io/Sana/Open-H3-Regenerate-2K/#ic), on
ZeroGPU. The page is a demo; `app.py` also serves a small JSON API that Bloom, the agent on
[aayanmishra.com](https://www.aayanmishra.com), calls when a visitor asks it for an image or a 2K video.

## Setting it up

1. Create a Gradio Space and upload `app.py`, `upscaler.py`, `ic_runner.py`, `requirements.txt`,
   `packages.txt` and this README.
2. In **Settings → Space hardware**, choose **ZeroGPU** (needs a PRO account or an organization).
3. After each start, the upscaler downloads NVIDIA's code (from GitHub, at a pinned commit) and about
   125 GB of weights (the text encoder as Qwen's 8-bit copy, expanded to bfloat16 as it loads). `/gradio_api/call/upscaler` says how far it's got; images work meanwhile.
4. `UPSCALE_SECONDS` (a Space variable, default 900) is the most an upscale may take. ZeroGPU books
   it in full on its biggest GPU, which counts double against the daily allowance.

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

2K upscaling is a job that runs for several minutes: upload the MP4 (`/gradio_api/upload`), start it
with `/gradio_api/call/upscale_start` (`[video, prompt, seed, job]`, where `job` is 32 hex characters
you choose), and collect it with `/gradio_api/call/upscale_result` (`[job]`). See the top of `app.py`.

## Safety

Prompts with explicit words are refused before any GPU time is spent, and every image is
checked with [Falconsai/nsfw_image_detection](https://huggingface.co/Falconsai/nsfw_image_detection)
before it's returned.
