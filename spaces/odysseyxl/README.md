---
title: OdysseyXL
emoji: 🏔️
colorFrom: gray
colorTo: blue
sdk: gradio
sdk_version: 5.50.0
app_file: app.py
pinned: false
short_description: My SDXL fine-tunes for photorealism, on ZeroGPU
models:
  - aayanmishra-ml/OdysseyXL-V2.5
  - aayanmishra-ml/OdysseyXL-V2
  - aayanmishra-ml/OdysseyXL-V1
  - aayanmishra-ml/OdysseyXL-Origin
# Downloaded when the Space is built, so restarts don't wait on ~28 GB of weights.
# (Only the big files: the configs are fetched at startup. The repos' single-file
# checkpoints aren't needed, so they're left out.)
preload_from_hub:
  - aayanmishra-ml/OdysseyXL-V2.5 unet/diffusion_pytorch_model.safetensors,text_encoder/model.safetensors,text_encoder_2/model.safetensors
  - aayanmishra-ml/OdysseyXL-V2 unet/diffusion_pytorch_model.safetensors,text_encoder/model.safetensors,text_encoder_2/model.safetensors
  - aayanmishra-ml/OdysseyXL-V1 unet/diffusion_pytorch_model.safetensors,text_encoder/model.safetensors,text_encoder_2/model.safetensors
  - aayanmishra-ml/OdysseyXL-Origin unet/diffusion_pytorch_model.safetensors,text_encoder/model.safetensors,text_encoder_2/model.safetensors
  - madebyollin/sdxl-vae-fp16-fix diffusion_pytorch_model.safetensors,config.json
  - Falconsai/nsfw_image_detection model.safetensors,config.json,preprocessor_config.json
---

# OdysseyXL

My SDXL fine-tunes for photorealism, running on ZeroGPU. The page is a demo; `app.py` also
serves a small JSON API that Bloom, the agent on [aayanmishra.com](https://www.aayanmishra.com),
calls when a visitor asks it for an image.

## Setting it up

1. Create a Gradio Space and upload these three files.
2. In **Settings → Space hardware**, choose **ZeroGPU** (needs a PRO account or an organization).
3. To add a model, add an entry to `MODELS` in `app.py` (and its weights to `preload_from_hub`
   above). Each model adds about 7 GB of memory.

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

The inputs, in order: `prompt`, `model` (id, name or just the version, empty for the newest),
`negative_prompt` (added to a built-in one), `aspect` (`square`, `portrait` or `landscape`),
`steps` and `guidance` (0 for the model's defaults) and `seed` (-1 for random). A refused
request completes with `{"error": "unsafe_prompt" | "unsafe_image" | "bad_request", "message": ...}`.

`/gradio_api/call/models` (with `{"data": []}`) lists the models and their defaults.

## Safety

Prompts with explicit words are refused before any GPU time is spent, and every image is
checked with [Falconsai/nsfw_image_detection](https://huggingface.co/Falconsai/nsfw_image_detection)
before it's returned.
