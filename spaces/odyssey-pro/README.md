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
short_description: Plans, makes, checks and fixes images and videos, on ZeroGPU
startup_duration_timeout: 1h
models:
  - unsloth/Qwen4-35B-A3B-GGUF
  - unsloth/MiniMax-H3-Image-GGUF
  - unsloth/MiniMax-H3-GGUF
  - MiniMaxAI/MiniMax-H3-Image
# Downloaded when the Space is built (about 87 GB), so restarts don't wait on them. Qwen4's vision
# projector (0.9 GB) is fetched when the app starts instead.
preload_from_hub:
  - unsloth/Qwen4-35B-A3B-GGUF UD-Q2_K_XL/Qwen4-35B-A3B-UD-Q2_K_XL-00001-of-00002.gguf,UD-Q2_K_XL/Qwen4-35B-A3B-UD-Q2_K_XL-00002-of-00002.gguf
  - unsloth/MiniMax-H3-Image-GGUF minimax_h3_image_pruned-UD-Q6_K_XL.gguf
  - MiniMaxAI/MiniMax-H3-Image vae/diffusion_pytorch_model.safetensors
  - unsloth/MiniMax-H3-GGUF minimax_h3_fl2va_pruned-Q6_K.gguf,qwen3vl_32b_minimax_h3-Q4_K_M.gguf,vae/minimax_h3_video_vae_fp16.safetensors,vae/minimax_h3_audio_vae_fp32.safetensors
  - Falconsai/nsfw_image_detection model.safetensors,config.json,preprocessor_config.json
---

# Odyssey Pro (alpha)

An agentic multimodal generation system: write a short request, and it plans the piece, decides
whether it should be a still image or a short video with sound, makes it, then checks what it made
against what you asked for and fixes what's wrong.

## How it works

1. **Plan.** Qwen4-35B-A3B reads the request, decides between a still image and a video, writes the
   detailed English prompt MiniMax's models expect (following MiniMax's own prompt-writing guide for
   H3), and lists what the result must show: the subjects and how many, any words with their exact
   spelling, colours, positions and style.
2. **Make.** MiniMax-H3-Image draws the image. For a video it draws the opening frame first.
3. **Check.** Qwen4 looks at the picture and checks it against that list. If anything fails, it
   rewrites the prompt to fix just that.
4. **Fix.** H3-Image draws it again, Qwen4 checks the new picture, and whichever picture passes more
   checks is kept. One fix at most, to save GPU time.
5. **Film.** For a video, MiniMax-H3 films a five-second clip with its own soundtrack, starting from
   the checked opening frame, so the expensive step only runs on a picture that has passed.

A request can belong to a **project**: characters, a setting and a look. Qwen4 writes them into every
prompt and adds each character to the checks, so they stay the same from one picture to the next. A
character can also be shown in one of the request's reference pictures (below), which is only used if they're
in what's made. A video
can also **start from a picture** made earlier: Qwen4 looks at it to plan what happens next, and H3 films
from it, skipping steps 2 to 4.

A request can bring up to four **reference pictures**: someone or something to show again, a place, a look
to borrow, or a picture to change. Qwen4 looks at them first and refuses any that show someone under 18, a
public figure or anything sexual. H3-Image then draws from them (for a video, the opening frame, which the
clip follows), at up to 8 MP, and Qwen4 compares the result with them when it checks it.

The loop is in `odyssey_pro/agent.py`. The steps that need a GPU are passed in, so the same loop runs
on ZeroGPU (`app.py`) or on any machine with a large enough GPU.

## Running state-of-the-art models on one GPU

At full precision these models need several hundred GB of GPU memory, more than any single ZeroGPU
GPU has (96 GB at most). Odyssey Pro runs Unsloth's quantised GGUF builds instead:

| Part | Build | Size |
|---|---|---|
| Qwen4-35B-A3B | UD-Q2_K_XL | 16.2 GB on the GPU, plus an 11.5 GB n-gram table read from disk |
| Qwen4's vision projector, for checking | BF16 | 0.9 GB |
| MiniMax-H3-Image | UD-Q6_K_XL | 17.6 GB |
| MiniMax-H3 (video with sound) | Q6_K | 16.6 GB |
| Qwen3-VL-32B text encoder | Q4_K_M | 18.2 GB |
| Image, video and audio decoders | | about 6 GB |

They don't need to fit at once: each step starts its own program (llama.cpp for Qwen4,
stable-diffusion.cpp for MiniMax), which loads only that step's models and exits when it's done.
Planning, checking and images use half a GPU (48 GB); video uses a whole one (96 GB).

Measured on ZeroGPU (RTX Pro 6000 Blackwell):

| Step | Time |
|---|---|
| Planning with Qwen4 | about 7 s, or 55 s when its 16 GB isn't already in memory |
| A 16 MP image with MiniMax-H3-Image (5024×3360, 6 steps) | about 55 s |
| A video's 4 MP opening frame | about 15 s |
| Checking a picture with Qwen4 | 6 to 14 s |
| A five-second video with sound with MiniMax-H3 (1344×768, 8 steps) | about 128 s |

A whole 16 MP image, checked, took about 80 s (about 2½ minutes when it needs a fix); a checked
1344×768 video took about 2¾ minutes. Images come back as a 2048 px copy plus `full`, the 16 MP
original, which the Space keeps for a day. Videos are made at H3's largest native size; MiniMax's 2K
regenerator isn't released.

## Setting it up

1. Create a Gradio Space and upload `app.py`, the `odyssey_pro` folder, `requirements.txt`, `packages.txt`
   and this README.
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
| `start_project` | the same (with an image's `megapixels`), then project (JSON text) and picture (an uploaded file, or null) | The same, for a request in a project or a video that starts from a picture |
| `start_references` | the same as `start` (with `megapixels`), then project, references (a list of 1 to 4 uploaded files) and made (JSON list: `true` for each one Odyssey Pro made, to cut off its watermark) | The same, for a request with reference pictures. Each upload is deleted once it's read |
| `result` | job | `{"status": "waiting" \| "planning" \| "drawing" \| "filming" \| "done" \| "error", "stage", ...}` |

Once Qwen4 has planned it, `result` includes `kind`, `aspect` and `prompt`. When it's done it also has
`image` (`data:image/webp;base64,...`) or `video` (`data:video/mp4;base64,...`), with `seed`, `width`,
`height` and `seconds`, and `checks`: one `{"item", "ok", "note", "fixed"}` for each thing it checked
(empty if checking didn't work that time; for a video, about its opening frame), with `fixed`, how many
the fix put right. While it's drawing, `stage` says whether it's `drawing`, `checking` (with `checks`, the list) or
`fixing` (with `fixing`, the ones it's putting right). A failed job has `error` (`unsafe_prompt`, `unsafe_image`, `bad_request`,
`no_plan`, `too_large`, `quota` or `failed`) and a `message`. Jobs are kept in memory for 30 minutes.
