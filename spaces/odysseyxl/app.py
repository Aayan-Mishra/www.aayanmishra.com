"""OdysseyXL 3.0, language models and 2K video upscaling on Hugging Face ZeroGPU.

A demo for people, and a small JSON API for aayanmishra.com.

OdysseyXL 3.0 (about 7 GB) stays in memory and goes onto the GPU only while it draws, so the others have
the GPU to themselves. The language models (llms.json, see llm/) download in the background after startup;
images work straight away. The upscaler (NVIDIA's Open-H3-Regenerate-2K-IC, see upscaler.py) is off unless
UPSCALER_DOWNLOAD=on: the disk doesn't hold both it and the language models, so that switches them off.

API (Gradio's HTTP API; send `Authorization: Bearer hf_...` so GPU time counts against that account)

  POST /gradio_api/call/generate
       {"data": [prompt, model, negative_prompt, aspect, steps, guidance, seed]}
       -> {"event_id": "..."}
  GET  /gradio_api/call/generate/{event_id}
       -> server-sent events. The "complete" event's data is a one-item list:
          [{"image": "data:image/webp;base64,...", "model": {...}, "prompt": "...", "seed": 42,
            "width": 1024, "height": 1024, "steps": 30, "guidance": 6.0, "seconds": 4.1}]
          or, when the request is refused, [{"error": "unsafe_prompt" | "unsafe_image" | "bad_request",
          "message": "..."}]. Anything else that goes wrong (such as running out of GPU time)
          arrives as an "error" event.

  model:    ignored apart from old callers' names: there's only OdysseyXL 3.0 now
  aspect:   "square" (1024×1024), "portrait" (832×1216) or "landscape" (1216×832)
  steps:    0 for the default, otherwise 10–50
  guidance: 0 for the default, otherwise 1–12
  seed:     -1 for a random one

  POST /gradio_api/call/models  {"data": []}  -> the model, with its defaults

  Language models:

  POST /gradio_api/call/chat_models {"data": []}
       -> [{"id": "athena-3-14b", "name": "...", "context": 32768, "max_output": 4096, "reasoning": false,
            "defaults": {...}, "status": {"stage": "waiting" | "downloading" | "ready" | "failed" | "off", ...}}]
  POST /gradio_api/call/chat {"data": [{"model": "athena-3-14b", "messages": [{"role": "user", "content": "Hi"}]}]}
       -> streams: each "generating" event's data is a one-item list with one of the events described at the top
          of llm/service.py. "complete" repeats the last one, which is always "done" or "error".

  2K upscaling, for 1344×768 clips of 5 to 16 s (upload the MP4 first with
  POST /gradio_api/upload, then pass {"path": <uploaded path>, "meta": {"_type": "gradio.FileData"}}):

  POST /gradio_api/call/upscale_start  {"data": [video, prompt, seed, job]}
       job: 32 hex characters you choose. It runs for several minutes; collect the result with
  POST /gradio_api/call/upscale_result {"data": [job]}
       -> {"status": "waiting" | "upscaling"} while it runs, then
          {"status": "done", "video": "/gradio_api/file=/tmp/odysseyxl-2k/....mp4", "width": 2560,
           "height": 1440, "seconds": 300.1}
          or {"status": "error", "error": "not_ready" | "bad_request" | "unsafe_prompt" | "unsafe_video" |
           "quota" | "failed", "message": "..."}
  POST /gradio_api/call/upscaler  {"data": []}  -> {"stage": "downloading" | "ready" | "failed", ...}
"""

from __future__ import annotations

import base64
import io
import os
import random
import re
import secrets
import shutil
import subprocess
import tempfile
import threading
import time
from dataclasses import asdict, dataclass
from pathlib import Path

import gradio as gr
import spaces
import torch
from diffusers import (
    AutoencoderKL,
    DPMSolverMultistepScheduler,
    EulerAncestralDiscreteScheduler,
    EulerDiscreteScheduler,
    StableDiffusionXLPipeline,
)
from transformers import pipeline as hf_pipeline

import upscaler
from llm import service as llms


@dataclass(frozen=True)
class Model:
    id: str
    name: str
    repo: str
    about: str
    default: bool = False
    steps: int = 30
    guidance: float = 6.0
    # "dpmpp_2m_karras", "euler_a" or "euler"
    scheduler: str = "dpmpp_2m_karras"


MODEL = Model(
    id="odysseyxl-3.0",
    name="OdysseyXL 3.0",
    repo="aayanmishra-ml/OdysseyXL-V2",  # the repos' names don't match the releases: V2 is 3.0
    about="Balances portraits, nature and abstract images. Trained on four A100s with better noise scheduling.",
    default=True,
)
MODELS: list[Model] = [MODEL]

ASPECTS = {"square": (1024, 1024), "portrait": (832, 1216), "landscape": (1216, 832)}

DEFAULT_NEGATIVE = (
    "lowres, blurry, out of focus, jpeg artifacts, watermark, signature, text, logo, "
    "deformed, disfigured, extra fingers, bad hands, bad anatomy, cartoon, 3d render, "
    "nsfw, nude, naked"
)

# Refused before any GPU time is spent. The image check below is the real backstop.
BLOCKED_PROMPT = re.compile(
    r"\b(nude|naked|nsfw|porn\w*|sex(ual|y)?|hentai|erotic\w*|topless|lingerie|undress\w*|gore|gory|"
    r"dismember\w*|decapitat\w*|child\s*abuse|cp)\b",
    re.IGNORECASE,
)
# Images this classifier scores as NSFW at or above this are never returned.
SAFETY_MODEL = "Falconsai/nsfw_image_detection"
SAFETY_THRESHOLD = 0.5

MAX_PROMPT_CHARS = 600
DTYPE = torch.float16

# 2K upscaling. ZeroGPU books the whole duration up front on its biggest GPU (which counts double), and
# refuses a call when that's more than the time left, so this is the most an upscale may take.
UPSCALE_GPU = {"size": "xlarge", "duration": int(os.environ.get("UPSCALE_SECONDS", "900"))}
UPSCALE_MAX_BYTES = 25 * 2**20
UPSCALE_MIN_SECONDS, UPSCALE_MAX_SECONDS = 4.6, 16.0
OUT_DIR = Path(tempfile.gettempdir()) / "odysseyxl-2k"
OUT_DIR.mkdir(parents=True, exist_ok=True)
OUT_KEEP_SECONDS = 24 * 3600
JOB_TTL_SECONDS = 60 * 60
JOB_ID = re.compile(r"^[0-9a-f]{32}$")


# --- Loading ------------------------------------------------------------------------------------

# In memory, not on the GPU: anything on "cuda" here would be packed onto the GPU for every call,
# the upscaler's included. render() moves it there for the few seconds it draws.
# SDXL's own VAE overflows in half precision and comes out black; this one is a drop-in fix.
vae = AutoencoderKL.from_pretrained("madebyollin/sdxl-vae-fp16-fix", torch_dtype=DTYPE)
pipe = StableDiffusionXLPipeline.from_pretrained(MODEL.repo, vae=vae, torch_dtype=DTYPE, use_safetensors=True)
pipe.set_progress_bar_config(disable=True)

# small enough to run on the CPU, for images and for frames of upscaled clips
safety = hf_pipeline("image-classification", model=SAFETY_MODEL, device="cpu")

DEFAULT = MODEL
upscaler.start_background()
if upscaler.wanted():
    llms.STORE.switch_off("the 2K upscaler is using the disk")
else:
    llms.STORE.start()
print(f"[startup] torch {torch.__version__}, OdysseyXL 3.0 loaded", flush=True)


def scheduler_for(model: Model, pipe: StableDiffusionXLPipeline):
    config = pipe.scheduler.config
    if model.scheduler == "euler_a":
        return EulerAncestralDiscreteScheduler.from_config(config)
    if model.scheduler == "euler":
        return EulerDiscreteScheduler.from_config(config)
    return DPMSolverMultistepScheduler.from_config(config, use_karras_sigmas=True, algorithm_type="dpmsolver++")


def find_model(wanted: str | None) -> Model:
    """Only OdysseyXL 3.0 is here now; older callers may still name 2.5, 2.0 or 1.0."""
    return MODEL


@dataclass
class Request:
    prompt: str
    model: Model
    negative: str
    width: int
    height: int
    steps: int
    guidance: float
    seed: int


class Refused(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def parse(prompt, model, negative_prompt, aspect, steps, guidance, seed) -> Request:
    prompt = " ".join(str(prompt or "").split())
    if not prompt:
        raise Refused("bad_request", "Write a prompt first.")
    if len(prompt) > MAX_PROMPT_CHARS:
        raise Refused("bad_request", f"Keep the prompt under {MAX_PROMPT_CHARS} characters.")
    if BLOCKED_PROMPT.search(prompt):
        raise Refused("unsafe_prompt", "That prompt isn't allowed here.")
    m = find_model(model)
    width, height = ASPECTS.get(str(aspect or "square").strip().lower(), ASPECTS["square"])
    steps = int(steps or 0)
    guidance = float(guidance or 0)
    seed = int(seed if seed not in (None, "") else -1)
    negative = " ".join(str(negative_prompt or "").split())[:MAX_PROMPT_CHARS]
    return Request(
        prompt=prompt,
        model=m,
        negative=f"{DEFAULT_NEGATIVE}, {negative}" if negative else DEFAULT_NEGATIVE,
        width=width,
        height=height,
        steps=min(50, max(10, steps)) if steps else m.steps,
        guidance=min(12.0, max(1.0, guidance)) if guidance else m.guidance,
        seed=seed if 0 <= seed < 2**32 else random.randrange(2**32),
    )


def gpu_seconds(r: Request) -> int:
    """How long to ask ZeroGPU for: shorter requests get through the queue sooner."""
    return int(min(90, 10 + r.steps * 0.6 * (r.width * r.height) / (1024 * 1024)))


image_lock = threading.Lock()


@spaces.GPU(duration=gpu_seconds)
def render(r: Request):
    pipe.to("cuda")
    try:
        pipe.scheduler = scheduler_for(r.model, pipe)
        generator = torch.Generator("cuda").manual_seed(r.seed)
        return pipe(
            prompt=r.prompt,
            negative_prompt=r.negative,
            width=r.width,
            height=r.height,
            num_inference_steps=r.steps,
            guidance_scale=r.guidance,
            generator=generator,
        ).images[0]
    finally:
        pipe.to("cpu")


def nsfw_score(image) -> float:
    scores = {s["label"].lower(): s["score"] for s in safety(image)}
    return scores.get("nsfw", 0.0)


def make(r: Request):
    started = time.perf_counter()
    with image_lock:
        image = render(r)
    if nsfw_score(image) >= SAFETY_THRESHOLD:
        raise Refused("unsafe_image", "The image didn't pass the safety check, so it wasn't kept.")
    return image, round(time.perf_counter() - started, 2)


# --- API -----------------------------------------------------------------------------------------

def model_info(m: Model) -> dict:
    return {k: v for k, v in asdict(m).items() if k != "scheduler"}


def generate_api(prompt, model, negative_prompt, aspect, steps, guidance, seed) -> dict:
    try:
        r = parse(prompt, model, negative_prompt, aspect, steps, guidance, seed)
        image, seconds = make(r)
    except Refused as e:
        return {"error": e.code, "message": e.message}
    buf = io.BytesIO()
    image.save(buf, format="WEBP", quality=90, method=6)
    return {
        "image": "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode(),
        "model": model_info(r.model),
        "prompt": r.prompt,
        "seed": r.seed,
        "width": r.width,
        "height": r.height,
        "steps": r.steps,
        "guidance": r.guidance,
        "seconds": seconds,
    }


def models_api() -> list[dict]:
    return [model_info(m) for m in MODELS]


# --- 2K upscaling --------------------------------------------------------------------------------

class UpscaleRefused(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def clip_info(path: str) -> tuple[float, int, int]:
    import av

    with av.open(path) as clip:
        stream = clip.streams.video[0]
        seconds = float(stream.duration * stream.time_base) if stream.duration else float(clip.duration or 0) / 1e6
        return seconds, stream.codec_context.width, stream.codec_context.height


def sample_frames(path: str, count: int = 4):
    """A few frames spread through the clip, and its last. Only those become images: a 2K clip has
    hundreds of frames of 11 MB each."""
    import av

    with av.open(path) as clip:
        stream = clip.streams.video[0]
        total = stream.frames or int(float(clip.duration or 0) / 1e6 * float(stream.average_rate or 24))
        step = max(1, total // count) if total else 24
        picked, last = [], None
        for i, frame in enumerate(clip.decode(video=0)):
            last = frame
            if i % step == 0 and len(picked) < count:
                picked.append(frame.to_image())
        if last is not None:
            picked.append(last.to_image())
    return picked


def check_upscale(video, prompt) -> tuple[str, str]:
    if not upscaler.ready():
        st = upscaler.state()
        raise UpscaleRefused("not_ready", f"The upscaler isn't ready yet ({st['stage']} {st['detail']}).".replace(" )", ")"))
    path = str(video or "")
    if not path or not Path(path).is_file():
        raise UpscaleRefused("bad_request", "Send an MP4.")
    if Path(path).stat().st_size > UPSCALE_MAX_BYTES:
        raise UpscaleRefused("bad_request", "Send an MP4 under 25 MB.")
    prompt = " ".join(str(prompt or "").split())[:4000]
    if BLOCKED_PROMPT.search(prompt):
        raise UpscaleRefused("unsafe_prompt", "That prompt isn't allowed here.")
    try:
        seconds, width, height = clip_info(path)
    except Exception:  # noqa: BLE001
        raise UpscaleRefused("bad_request", "That isn't a video this can read.") from None
    if not UPSCALE_MIN_SECONDS <= seconds <= UPSCALE_MAX_SECONDS or width <= height:
        raise UpscaleRefused("bad_request", "Send a landscape clip of 5 to 16 seconds, ideally 1344×768.")
    return path, prompt


@spaces.GPU(**UPSCALE_GPU)
def upscale_gpu(draft: str, prompt: str, seed: int, out: str) -> None:
    upscaler.run(draft, prompt, int(seed), out, timeout=UPSCALE_GPU["duration"] - 20)


def keep_out(raw: Path) -> str:
    """Checks a few frames, moves the clip to where Gradio serves it (playable while it loads), and
    clears out old ones. Returns its path."""
    for frame in sample_frames(str(raw)):
        if nsfw_score(frame) >= SAFETY_THRESHOLD:
            raise UpscaleRefused("unsafe_video", "The video didn't pass the safety check, so it wasn't kept.")
    now = time.time()
    for old in OUT_DIR.glob("*.mp4"):
        if now - old.stat().st_mtime > OUT_KEEP_SECONDS:
            old.unlink(missing_ok=True)
    final = OUT_DIR / f"{secrets.token_urlsafe(24)}.mp4"
    ffmpeg = shutil.which("ffmpeg")
    if ffmpeg:
        subprocess.run([ffmpeg, "-nostdin", "-y", "-v", "error", "-i", str(raw), "-c", "copy",
                        "-movflags", "+faststart", str(final)], check=True, timeout=120)
    else:
        shutil.copy(raw, final)
    return f"/gradio_api/file={final}"


upscale_jobs: dict[str, dict] = {}
upscale_jobs_lock = threading.Lock()


def set_upscale_job(job: str, **fields) -> None:
    with upscale_jobs_lock:
        cutoff = time.time() - JOB_TTL_SECONDS
        for old in [j for j, v in upscale_jobs.items() if v["updated"] < cutoff]:
            del upscale_jobs[old]
        upscale_jobs[job] = {**fields, "updated": time.time()}


def upscale_start_api(video, prompt, seed, job) -> dict:
    job = str(job or "")
    if not JOB_ID.match(job):
        return {"status": "error", "error": "bad_request", "message": "Send a job id of 32 hex characters."}
    with upscale_jobs_lock:
        if job in upscale_jobs:
            return {"status": "error", "error": "bad_request", "message": "That job already exists."}
    started = time.perf_counter()
    work = Path(tempfile.mkdtemp(prefix="upscale-"))
    try:
        draft, prompt = check_upscale(video, prompt)
        set_upscale_job(job, status="upscaling")
        seed = int(seed) if seed not in (None, "") and 0 <= int(seed) < 2**62 else random.randrange(2**31)
        raw = work / "out.mp4"
        upscale_gpu(draft, prompt, seed, str(raw))
        path = keep_out(raw)
        _, width, height = clip_info(path.split("=", 1)[1])
        set_upscale_job(job, status="done", video=path, width=width, height=height,
                        seconds=round(time.perf_counter() - started, 1))
    except UpscaleRefused as e:
        set_upscale_job(job, status="error", error=e.code, message=e.message)
    except Exception as e:  # noqa: BLE001
        print(f"[upscale] {job} failed: {e!r}", flush=True)
        quota = re.search(r"quota|exceeded|ZeroGPU", str(e), re.I)
        set_upscale_job(job, status="error", error="quota" if quota else "failed",
                        message="Out of GPU time for today." if quota else "It couldn't be upscaled just now.")
    finally:
        shutil.rmtree(work, ignore_errors=True)
    with upscale_jobs_lock:
        return {"status": upscale_jobs[job]["status"]}


def upscale_result_api(job) -> dict:
    job = str(job or "")
    if not JOB_ID.match(job):
        return {"status": "error", "error": "bad_request", "message": "Send a job id of 32 hex characters."}
    with upscale_jobs_lock:
        entry = upscale_jobs.get(job)
    if entry is None:
        return {"status": "waiting"}  # queued for the GPU, or not started
    return {k: v for k, v in entry.items() if k != "updated"}


def upscaler_api() -> dict:
    return upscaler.state()


def upscale_ui(video, prompt):
    work = Path(tempfile.mkdtemp(prefix="upscale-"))
    try:
        draft, prompt = check_upscale(video, prompt)
        raw = work / "out.mp4"
        upscale_gpu(draft, prompt, random.randrange(2**31), str(raw))
        return keep_out(raw).split("=", 1)[1]
    except UpscaleRefused as e:
        raise gr.Error(e.message) from None
    finally:
        shutil.rmtree(work, ignore_errors=True)


# --- Demo ----------------------------------------------------------------------------------------

def generate_ui(prompt, model_name, aspect, negative_prompt, steps, guidance, seed, randomize):
    try:
        r = parse(prompt, model_name, negative_prompt, aspect.lower(), steps, guidance, -1 if randomize else seed)
        image, seconds = make(r)
    except Refused as e:
        raise gr.Error(e.message)
    return image, f"**{r.model.name}** · seed {r.seed} · {r.steps} steps · {seconds}s", r.seed


EXAMPLES = [
    "A lighthouse on a rocky coast at dusk, waves breaking, long exposure, warm light in the window",
    "Portrait of an old fisherman with a weathered face, soft window light, 85mm, shallow depth of field",
    "A misty pine forest at sunrise, light rays through the trees, dew on the ferns",
    "A red vintage car parked on a wet Tokyo street at night, neon reflections, cinematic",
]

with gr.Blocks(title="OdysseyXL") as demo:
    gr.Markdown("# OdysseyXL\nMy SDXL fine-tune for photorealism, OdysseyXL 3.0. Describe a scene and generate.")
    with gr.Tab("Images"):
        with gr.Row():
            with gr.Column(scale=2):
                prompt_in = gr.Textbox(label="Prompt", lines=3, max_length=MAX_PROMPT_CHARS, placeholder=EXAMPLES[0])
                aspect_in = gr.Radio(["Square", "Portrait", "Landscape"], value="Square", label="Shape")
                gr.Markdown(MODEL.about, elem_classes="info")
                with gr.Accordion("Advanced", open=False):
                    negative_in = gr.Textbox(label="Also avoid", placeholder="Added to the built-in negative prompt")
                    steps_in = gr.Slider(10, 50, value=MODEL.steps, step=1, label="Steps")
                    guidance_in = gr.Slider(1, 12, value=MODEL.guidance, step=0.5, label="Guidance")
                    with gr.Row():
                        seed_in = gr.Number(value=0, precision=0, label="Seed")
                        randomize_in = gr.Checkbox(value=True, label="Random seed")
                go = gr.Button("Generate", variant="primary")
                gr.Examples(EXAMPLES, inputs=prompt_in)
            with gr.Column(scale=3):
                image_out = gr.Image(label="Image", format="webp", show_label=False, height=640)
                info_out = gr.Markdown(elem_classes="info")
    with gr.Tab("2K upscale", visible=upscaler.wanted()):
        gr.Markdown(
            "Redraws a 1344×768 clip at 2560×1440 with NVIDIA's "
            "[Open-H3-Regenerate-2K-IC](https://nvlabs.github.io/Sana/Open-H3-Regenerate-2K/#ic), keeping its "
            "faces, text, timing and sound. It takes several minutes on the biggest ZeroGPU GPU.",
            elem_classes="info",
        )
        with gr.Row():
            with gr.Column():
                up_video_in = gr.Video(label="1344×768 clip (5 to 16 s)", sources=["upload"])
                up_prompt_in = gr.Textbox(label="The prompt it was filmed from", lines=3)
                up_go = gr.Button("Upscale to 2K", variant="primary")
            with gr.Column():
                up_video_out = gr.Video(label="2K", interactive=False)

    def generate_ui_one(prompt, aspect, negative_prompt, steps, guidance, seed, randomize):
        return generate_ui(prompt, MODEL.name, aspect, negative_prompt, steps, guidance, seed, randomize)

    inputs = [prompt_in, aspect_in, negative_in, steps_in, guidance_in, seed_in, randomize_in]
    for trigger in (go.click, prompt_in.submit):
        trigger(generate_ui_one, inputs, [image_out, info_out, seed_in], api_visibility="private", concurrency_limit=1)
    up_go.click(upscale_ui, [up_video_in, up_prompt_in], up_video_out, api_visibility="private", concurrency_limit=1)

    # The JSON API. Hidden components, so it works the same in any Gradio version.
    with gr.Group(visible=False):
        api_in = [
            gr.Textbox(label="prompt"),
            gr.Textbox(label="model"),
            gr.Textbox(label="negative_prompt"),
            gr.Textbox(label="aspect"),
            gr.Number(label="steps", precision=0),
            gr.Number(label="guidance"),
            gr.Number(label="seed", precision=0),
        ]
        api_out = gr.JSON(label="result")
        api_go, models_go, upscaler_go = gr.Button(), gr.Button(), gr.Button()
        up_file = gr.File(label="video", type="filepath")
        up_prompt, up_job = gr.Textbox(label="prompt"), gr.Textbox(label="job")
        up_seed = gr.Number(label="seed", precision=0)
        up_start_go, up_result_go = gr.Button(), gr.Button()
        # Never clicked. At startup ZeroGPU looks for @spaces.GPU functions among Gradio's own handlers,
        # and the API reaches these only indirectly, so they're wired up here as well.
        gpu_text, gpu_number = gr.Textbox(), gr.Number(precision=0)
        render_go, upscale_go = gr.Button(), gr.Button()
        chat_in, gpu_messages, gpu_options = gr.JSON(label="request"), gr.JSON(), gr.JSON()
        chat_go, chat_models_go, large_go, xlarge_go = gr.Button(), gr.Button(), gr.Button(), gr.Button()
    api_go.click(generate_api, api_in, api_out, api_name="generate", concurrency_limit=1)
    models_go.click(models_api, None, api_out, api_name="models")
    upscaler_go.click(upscaler_api, None, api_out, api_name="upscaler")
    up_start_go.click(upscale_start_api, [up_file, up_prompt, up_seed, up_job], api_out, api_name="upscale_start",
                      concurrency_limit=1)
    up_result_go.click(upscale_result_api, [up_job], api_out, api_name="upscale_result", concurrency_limit=8)
    chat_go.click(llms.chat_api, chat_in, api_out, api_name="chat", concurrency_limit=2)
    chat_models_go.click(llms.models_api, None, api_out, api_name="chat_models", concurrency_limit=8)
    for go_, run_ in ((large_go, llms.run_large), (xlarge_go, llms.run_xlarge)):
        go_.click(run_, [gpu_text, gpu_messages, gpu_options], api_out, api_visibility="private")
    render_go.click(render, [gpu_text], gpu_text, api_visibility="private")
    upscale_go.click(upscale_gpu, [gpu_text, gpu_text, gpu_number, gpu_text], None, api_visibility="private")

demo.queue(max_size=20).launch(theme=gr.themes.Base(), css=".info { opacity: .7 }", allowed_paths=[str(OUT_DIR)])
