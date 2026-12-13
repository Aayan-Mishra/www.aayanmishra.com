"""OdysseyXL on Hugging Face ZeroGPU.

A demo for people, and a small JSON API for Bloom, the agent on aayanmishra.com.

To add a model, add an entry to MODELS below. Every model is loaded when the Space starts,
so each one adds about 7 GB of memory (they share the VAE, nothing else): four is about 28 GB.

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

  model:    a model id or name ("odysseyxl-3.0", "OdysseyXL 2.0", "2.0", "2"); empty for the default
  aspect:   "square" (1024×1024), "portrait" (832×1216) or "landscape" (1216×832)
  steps:    0 for the model's default, otherwise 10–50
  guidance: 0 for the model's default, otherwise 1–12
  seed:     -1 for a random one

  POST /gradio_api/call/models  {"data": []}  -> the models, with their defaults
"""

from __future__ import annotations

import base64
import io
import os
import random
import re
import time
from dataclasses import asdict, dataclass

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


# Newest first. The repos' names don't match the releases: Origin is 1.0, V1 is 2.0 and V2 is 3.0.
# V2.5 came last, fine-tuned from 3.0.
MODELS: list[Model] = [
    Model(
        id="odysseyxl-2.5",
        name="OdysseyXL 2.5",
        repo="aayanmishra-ml/OdysseyXL-V2.5",
        about="The newest release, fine-tuned further from 3.0.",
    ),
    Model(
        id="odysseyxl-3.0",
        name="OdysseyXL 3.0",
        repo="aayanmishra-ml/OdysseyXL-V2",
        about="Balances portraits, nature and abstract images. Trained on four A100s with better noise scheduling.",
        default=True,
    ),
    Model(
        id="odysseyxl-2.0",
        name="OdysseyXL 2.0",
        repo="aayanmishra-ml/OdysseyXL-V1",
        about="Fine-tuned again with scenery in mind, for better landscapes.",
    ),
    Model(
        id="odysseyxl-1.0",
        name="OdysseyXL 1.0",
        repo="aayanmishra-ml/OdysseyXL-Origin",
        about="The first release, trained partly on photos I took myself. Best at people.",
    ),
]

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


# --- Loading (at startup, so ZeroGPU can pack the weights for the GPU) ---------------------------

# SDXL's own VAE overflows in half precision and comes out black; this one is a drop-in fix.
vae = AutoencoderKL.from_pretrained("madebyollin/sdxl-vae-fp16-fix", torch_dtype=DTYPE)

pipes: dict[str, StableDiffusionXLPipeline] = {}
for m in MODELS:
    pipe = StableDiffusionXLPipeline.from_pretrained(m.repo, vae=vae, torch_dtype=DTYPE, use_safetensors=True)
    pipe.set_progress_bar_config(disable=True)
    pipes[m.id] = pipe.to("cuda")

safety = hf_pipeline("image-classification", model=SAFETY_MODEL, device="cuda")

BY_ID = {m.id: m for m in MODELS}
DEFAULT = next((m for m in MODELS if m.default), MODELS[0])


def scheduler_for(model: Model, pipe: StableDiffusionXLPipeline):
    config = pipe.scheduler.config
    if model.scheduler == "euler_a":
        return EulerAncestralDiscreteScheduler.from_config(config)
    if model.scheduler == "euler":
        return EulerDiscreteScheduler.from_config(config)
    return DPMSolverMultistepScheduler.from_config(config, use_karras_sigmas=True, algorithm_type="dpmsolver++")


def find_model(wanted: str | None) -> Model:
    """A model by id or name, or by its version number alone ("3.0", "3"). The default otherwise."""
    w = (wanted or "").strip().lower()
    if not w:
        return DEFAULT
    for m in MODELS:
        if w in (m.id, m.name.lower(), m.repo.lower()):
            return m
    version = re.search(r"(\d+)(?:\.(\d+))?", w)
    if version:
        major, minor = version.group(1), version.group(2) or "0"
        for m in MODELS:
            if m.id.endswith(f"-{major}.{minor}"):
                return m
    if "origin" in w:
        return BY_ID.get("odysseyxl-1.0", DEFAULT)
    return DEFAULT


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


@spaces.GPU(duration=gpu_seconds)
def render(r: Request):
    pipe = pipes[r.model.id]
    pipe.scheduler = scheduler_for(r.model, pipe)
    generator = torch.Generator("cuda").manual_seed(r.seed)
    image = pipe(
        prompt=r.prompt,
        negative_prompt=r.negative,
        width=r.width,
        height=r.height,
        num_inference_steps=r.steps,
        guidance_scale=r.guidance,
        generator=generator,
    ).images[0]
    scores = {s["label"].lower(): s["score"] for s in safety(image)}
    return image, scores.get("nsfw", 0.0)


def make(r: Request):
    started = time.perf_counter()
    image, nsfw = render(r)
    if nsfw >= SAFETY_THRESHOLD:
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


# --- Demo ----------------------------------------------------------------------------------------

def generate_ui(prompt, model_name, aspect, negative_prompt, steps, guidance, seed, randomize):
    try:
        r = parse(prompt, model_name, negative_prompt, aspect.lower(), steps, guidance, -1 if randomize else seed)
        image, seconds = make(r)
    except Refused as e:
        raise gr.Error(e.message)
    return image, f"**{r.model.name}** · seed {r.seed} · {r.steps} steps · {seconds}s", r.seed


def defaults_for(model_name):
    m = find_model(model_name)
    return m.steps, m.guidance, m.about


EXAMPLES = [
    "A lighthouse on a rocky coast at dusk, waves breaking, long exposure, warm light in the window",
    "Portrait of an old fisherman with a weathered face, soft window light, 85mm, shallow depth of field",
    "A misty pine forest at sunrise, light rays through the trees, dew on the ferns",
    "A red vintage car parked on a wet Tokyo street at night, neon reflections, cinematic",
]

with gr.Blocks(title="OdysseyXL", theme=gr.themes.Base(), css=".info { opacity: .7 }") as demo:
    gr.Markdown("# OdysseyXL\nMy SDXL fine-tunes for photorealism. Pick a version, describe a scene, and generate.")
    with gr.Row():
        with gr.Column(scale=2):
            prompt_in = gr.Textbox(label="Prompt", lines=3, max_length=MAX_PROMPT_CHARS, placeholder=EXAMPLES[0])
            with gr.Row():
                model_in = gr.Dropdown([m.name for m in MODELS], value=DEFAULT.name, label="Model")
                aspect_in = gr.Radio(["Square", "Portrait", "Landscape"], value="Square", label="Shape")
            about = gr.Markdown(DEFAULT.about, elem_classes="info")
            with gr.Accordion("Advanced", open=False):
                negative_in = gr.Textbox(label="Also avoid", placeholder="Added to the built-in negative prompt")
                steps_in = gr.Slider(10, 50, value=DEFAULT.steps, step=1, label="Steps")
                guidance_in = gr.Slider(1, 12, value=DEFAULT.guidance, step=0.5, label="Guidance")
                with gr.Row():
                    seed_in = gr.Number(value=0, precision=0, label="Seed")
                    randomize_in = gr.Checkbox(value=True, label="Random seed")
            go = gr.Button("Generate", variant="primary")
            gr.Examples(EXAMPLES, inputs=prompt_in)
        with gr.Column(scale=3):
            image_out = gr.Image(label="Image", format="webp", show_label=False, height=640)
            info_out = gr.Markdown(elem_classes="info")

    model_in.change(defaults_for, model_in, [steps_in, guidance_in, about], show_api=False)
    inputs = [prompt_in, model_in, aspect_in, negative_in, steps_in, guidance_in, seed_in, randomize_in]
    for trigger in (go.click, prompt_in.submit):
        trigger(generate_ui, inputs, [image_out, info_out, seed_in], show_api=False, concurrency_limit=1)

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
        api_go = gr.Button()
        models_go = gr.Button()
    api_go.click(generate_api, api_in, api_out, api_name="generate", concurrency_limit=1)
    models_go.click(models_api, None, api_out, api_name="models")

demo.queue(max_size=20).launch()
