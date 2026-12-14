---
title: Odyssey Pro
emoji: 🌌
colorFrom: gray
colorTo: indigo
sdk: gradio
sdk_version: 6.33.0
python_version: "3.12"
app_file: app.py
pinned: false
short_description: An agentic multimodal generation system, on ZeroGPU
startup_duration_timeout: 1h
models:
  - unsloth/Qwen4-35B-A3B-GGUF
  - unsloth/MiniMax-H3-Image-GGUF
  - unsloth/MiniMax-H3-GGUF
  - MiniMaxAI/MiniMax-H3-Image
# Downloaded when the Space is built (about 87 GB), so restarts don't wait on them.
preload_from_hub:
  - unsloth/Qwen4-35B-A3B-GGUF UD-Q2_K_XL/Qwen4-35B-A3B-UD-Q2_K_XL-00001-of-00002.gguf,UD-Q2_K_XL/Qwen4-35B-A3B-UD-Q2_K_XL-00002-of-00002.gguf
  - unsloth/MiniMax-H3-Image-GGUF minimax_h3_image_pruned-UD-Q6_K_XL.gguf
  - MiniMaxAI/MiniMax-H3-Image vae/diffusion_pytorch_model.safetensors
  - unsloth/MiniMax-H3-GGUF minimax_h3_fl2va_pruned-Q6_K.gguf,qwen3vl_32b_minimax_h3-Q4_K_M.gguf,vae/minimax_h3_video_vae_fp16.safetensors,vae/minimax_h3_audio_vae_fp32.safetensors
  - Falconsai/nsfw_image_detection model.safetensors,config.json,preprocessor_config.json
---

# Odyssey Pro (alpha)

An agentic multimodal generation system: write a short request, and it plans the piece, writes its own
detailed prompt, decides whether it should be a still image or a short video with sound, and makes it.

## How it works

1. **Qwen4-35B-A3B** reads the request, decides whether it should be a still image or a video, and
   rewrites it as the detailed English prompt MiniMax's models expect (following MiniMax's own
   prompt-writing guide for H3).
2. **MiniMax-H3-Image** draws the image, or **MiniMax-H3** films a five-second clip with its own
   soundtrack. Both share one Qwen3-VL-32B text encoder.

## Running state-of-the-art models on one GPU

At full precision these models need several hundred GB of GPU memory, more than any single ZeroGPU
GPU has (96 GB at most). Odyssey Pro runs Unsloth's quantised GGUF builds instead:

| Part | Build | Size |
|---|---|---|
| Qwen4-35B-A3B | UD-Q2_K_XL | 16.2 GB on the GPU, plus an 11.5 GB n-gram table read from disk |
| MiniMax-H3-Image | UD-Q6_K_XL | 17.6 GB |
| MiniMax-H3 (video with sound) | Q6_K | 16.6 GB |
| Qwen3-VL-32B text encoder | Q4_K_M | 18.2 GB |
| Image, video and audio decoders | | about 6 GB |

They don't need to fit at once: each step starts its own program (llama.cpp for Qwen4,
stable-diffusion.cpp for MiniMax), which loads only that step's models and exits when it's done.
Planning and images use half a GPU (48 GB); video uses a whole one (96 GB).

Measured on ZeroGPU (RTX Pro 6000 Blackwell):

| Step | Time |
|---|---|
| Planning with Qwen4 | about 7 s, or 55 s when its 16 GB isn't already in memory |
| An image with MiniMax-H3-Image (1216×832, 6 steps) | 10 to 24 s |
| A five-second video with sound with MiniMax-H3 (864×480, 8 steps) | about 41 s |

## Setting it up

1. Create a Gradio Space and upload `app.py`, `requirements.txt`, `packages.txt` and this README.
2. In **Settings → Space hardware**, choose **ZeroGPU** (a free account can host two ZeroGPU Spaces, PRO ten).
3. The first build downloads about 87 GB of models, and the first start about 1 GB of prebuilt
   llama.cpp and stable-diffusion.cpp programs, checked against their published checksums.
4. Check the log after the first request: each step prints what the programs said about the GPU.

The MiniMax models are under the MiniMax H3 Community License, which limits the territories they can be
used in. Check it covers where you are before using them.

## API

Send `Authorization: Bearer hf_...` with each call, so GPU time counts against that account's
ZeroGPU allowance. Each call is Gradio's two steps: `POST /gradio_api/call/<api>` with
`{"data": [...]}` returns an `event_id`, and `GET /gradio_api/call/<api>/<event_id>` streams the result.

A request runs as a job you check on, so a caller with a short time limit (like a website's API) never has to wait for it:

| API | Inputs | Result |
|---|---|---|
| `start` | request, want (`image`, `video` or `auto`), aspect (`square`, `portrait`, `landscape`, or empty to let Qwen4 choose), seed (-1 for random), job (32 hex characters you choose) | Starts the job. Don't wait for this call: ask `result` |
| `result` | job | `{"status": "waiting" \| "planning" \| "drawing" \| "filming" \| "done" \| "error", ...}` |

Once Qwen4 has planned it, `result` includes `kind`, `aspect` and `prompt`. When it's done it also has
`image` (`data:image/webp;base64,...`) or `video` (`data:video/mp4;base64,...`), with `seed`, `width`,
`height` and `seconds`. A failed job has `error` (`unsafe_prompt`, `unsafe_image`, `bad_request`,
`no_plan`, `too_large`, `quota` or `failed`) and a `message`. Jobs are kept in memory for 30 minutes.
