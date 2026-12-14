"""Odyssey Pro on Hugging Face ZeroGPU: an agentic multimodal generation system (alpha), built from quantised GGUFs.

Qwen4-35B-A3B (Unsloth's UD-Q2_K_XL GGUF, run by llama.cpp) reads a short request, decides whether it
should be an image or a video, and rewrites it into the detailed prompt MiniMax's models expect.
MiniMax-H3-Image (UD-Q6_K_XL) then draws the image, or MiniMax-H3 (Q6_K) films a short clip with its
own soundtrack. Both run in stable-diffusion.cpp and share one Qwen3-VL-32B text encoder (Q4_K_M).

At full precision these models need several hundred GB of GPU memory. Quantised, each step fits on one
ZeroGPU GPU: llama.cpp and stable-diffusion.cpp are started inside each GPU function and load only
what that step needs, so the models never have to fit on the GPU together.

API (Gradio's HTTP API; send `Authorization: Bearer hf_...` so GPU time counts against that account)

A request runs as a background job, because a video takes minutes: longer than most clients wait.

  POST /gradio_api/call/start   {"data": [request, want, aspect, seed, job]}
       want: "image", "video" or "auto" (Qwen4 decides); aspect: "square", "portrait", "landscape" or ""
       (Qwen4 decides); seed: -1 for a random one; job: 32 hex characters you choose.
       Don't wait for this call's result: ask for it with `result`.
  POST /gradio_api/call/result  {"data": [job]}
       -> [{"status": "waiting"}]                   queued, or no such job
          [{"status": "planning"}]                  Qwen4 is writing the prompt
          [{"status": "drawing" | "filming", "kind", "aspect", "prompt"}]
          [{"status": "done", "kind", "aspect", "prompt", "image": "data:image/webp;base64,..." or
            "video": "data:video/mp4;base64,...", "seed", "width", "height", "seconds"}]
          [{"status": "error", "error": "unsafe_prompt" | "unsafe_image" | "bad_request" | "no_plan" |
            "too_large" | "quota" | "failed", "message": "..."}]

  Each POST returns {"event_id": "..."}; GET /gradio_api/call/<api>/<event_id> streams server-sent
  events, and the "complete" event's data is the one-item list above. Jobs are kept for 30 minutes,
  in memory: a restart loses them.
"""

from __future__ import annotations

import base64
import hashlib
import io
import math
import json
import os
import random
import re
import shutil
import socket
import subprocess
import tarfile
import tempfile
import threading
import time
import urllib.request
from pathlib import Path

import gradio as gr
import spaces
from huggingface_hub import hf_hub_download
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from transformers import pipeline as hf_pipeline

# --- What runs -----------------------------------------------------------------------------------

# Prebuilt CUDA builds, pinned with their published checksums. ZeroGPU can't compile CUDA code, and
# stable-diffusion.cpp's builds carry no CUDA runtime of their own, so it uses llama.cpp's.
RUNTIMES = {
    "llama": (
        "https://github.com/ggml-org/llama.cpp/releases/download/b13171/llama-b13171-bin-ubuntu-cuda-12.8-x64.tar.gz",
        "cf3216ad10c759152cefae78fd99ed06c3463a0fbe0ca90d03acf237cf666742",
    ),
    "cudart": (
        "https://github.com/ggml-org/llama.cpp/releases/download/b13171/cudart-llama-b13171-bin-ubuntu-cuda-12.8-x64.tar.gz",
        "ae71fc04fd352174d58f64280ffec8fef0b082e78abab54cf32b711581878699",
    ),
    # Unsloth's fork: it runs MiniMax-H3's video mode as well as H3-Image. "newer" covers sm_86 to sm_120,
    # which includes ZeroGPU's RTX Pro 6000 Blackwell.
    "sd": (
        "https://github.com/unslothai/stable-diffusion.cpp/releases/download/master-982-0518b34-u1cffa3d/"
        "sd-master-982-0518b34-u1cffa3d-linux-x64-cuda12-newer.tar.gz",
        "cd2d040ba40b913fdbfc6141ec799f1674742a616b48dcbdbfbbb72258314e05",
    ),
}
RUNTIME_DIR = Path(os.environ.get("ODYSSEY_RUNTIME_DIR", str(Path.home() / ".cache" / "odyssey-pro")))

# Model files. All are preloaded when the Space is built (README.md), so these resolve from the cache.
QWEN = ("unsloth/Qwen4-35B-A3B-GGUF", [
    # The second part is Qwen4's n-gram table ("engram"): llama.cpp reads it from disk as needed.
    "UD-Q2_K_XL/Qwen4-35B-A3B-UD-Q2_K_XL-00001-of-00002.gguf",
    "UD-Q2_K_XL/Qwen4-35B-A3B-UD-Q2_K_XL-00002-of-00002.gguf",
])
H3_IMAGE = ("unsloth/MiniMax-H3-Image-GGUF", "minimax_h3_image_pruned-UD-Q6_K_XL.gguf")
H3_IMAGE_VAE = ("MiniMaxAI/MiniMax-H3-Image", "vae/diffusion_pytorch_model.safetensors")
H3_VIDEO = ("unsloth/MiniMax-H3-GGUF", "minimax_h3_fl2va_pruned-Q6_K.gguf")
TEXT_ENCODER = ("unsloth/MiniMax-H3-GGUF", "qwen3vl_32b_minimax_h3-Q4_K_M.gguf")
VIDEO_VAE = ("unsloth/MiniMax-H3-GGUF", "vae/minimax_h3_video_vae_fp16.safetensors")
AUDIO_VAE = ("unsloth/MiniMax-H3-GGUF", "vae/minimax_h3_audio_vae_fp32.safetensors")

SAFETY_MODEL = "Falconsai/nsfw_image_detection"
SAFETY_THRESHOLD = 0.5

IMAGE_SIZES = {"square": (1024, 1024), "portrait": (832, 1216), "landscape": (1216, 832)}
IMAGE_STEPS = 6  # H3-Image is distilled to 6 steps without guidance
VIDEO_SIZES = {"landscape": (864, 480), "portrait": (480, 864), "square": (640, 640)}
VIDEO_FRAMES = 124  # 5.2 s at 24 fps, the shortest clip Unsloth's own app offers
VIDEO_FPS = 24
VIDEO_STEPS = 8  # Unsloth's sample clip used 8; MiniMax suggests 20 for the best quality, at 2.5x the time

# ZeroGPU sizes and time limits. `large` is half an RTX Pro 6000 (48 GB); `xlarge` is all of it
# (96 GB) and uses the daily allowance twice as fast. Each step's models: Qwen4 16 GB; image 36 GB
# (H3-Image 17.6 + text encoder 18.2); video 41 GB plus the clip's working memory.
# Measured on the Space: loading Qwen4 takes about 51 s and writing the plan 3 s; H3-Image draws in 10 to
# 24 s, model loading included (slower when its files aren't already in memory). Only time used counts
# against the allowance, so the limits leave room.
PLAN_GPU = {"size": "large", "duration": 90}
IMAGE_GPU = {"size": "large", "duration": 45}
# A five-second clip took 41 s on the full GPU, model loading included. Its models and working memory
# come to about 43 GB, too close to half a GPU's 48 GB, which would also be half as fast.
VIDEO_GPU = {"size": "xlarge", "duration": 90}

MAX_REQUEST_CHARS = 600
MAX_PROMPT_CHARS = 4000
MAX_VIDEO_BYTES = 2_500_000  # small enough to pass back through a website's API as a data URL
JOB_TTL_SECONDS = 30 * 60

BLOCKED = re.compile(
    r"\b(nude|naked|nsfw|porn\w*|sex(ual|y)?|hentai|erotic\w*|topless|lingerie|undress\w*|gore|gory|"
    r"dismember\w*|decapitat\w*|child\s*abuse|cp)\b",
    re.IGNORECASE,
)

# Qwen4's instructions, from MiniMax's prompt-writing guidance for H3 (docs/VIDEO_PROMPT_WRITING_GUIDE)
# and H3-Image's note that it expects a complete English description of the whole picture.
PLANNER = """You write prompts for MiniMax's generation models. Given a short request, decide whether it should be a still image or a short video, then rewrite it as the detailed English prompt that model needs. Reply with JSON only: {"kind": "image" or "video", "aspect": "square", "portrait" or "landscape", "prompt": "..."}.

Choosing:
- If "Wanted" says image or video, use that.
- Otherwise choose video only when the request is about motion, action, sound or something happening over time; choose image for everything else.
- Keep the shape if one is given. If not, pick the one that suits the subject.

Image prompts (MiniMax-H3-Image): one paragraph of 80 to 180 words describing the finished picture as a whole: the main subject and what it looks like, where it sits in the frame, the setting and background, the light and time of day, colours and materials, and the medium or style (photograph, oil painting, 3D render and so on). Put any words that should appear in the picture in double quotes. Plain descriptive sentences, no lists.

Video prompts (MiniMax-H3: about five seconds, one continuous shot, with its own sound). Write exactly these three fields, each on its own line:
integrated_multimodal_description: [Shot 1] followed by the style (for example "Cinematic, live-action") and the opening framing, then what happens in order: what is on screen, how it moves, and how the camera moves. Write camera moves into the sentences with terms such as pushes in, pulls out, pans left, trucks right, tilts up, tracking shot, arc shot or static shot, adding "at slow speed" or "with small amplitude" when it matters. Mention each sound where it happens.
overall_soundscape: one to three sentences on the ambient and action sounds through the clip (wind, footsteps, engines, water), without music or speech.
non_diegetic_music: one or two sentences on background music, naming instruments and tempo rather than moods, or N/A.
Keep it to one shot, and add speech only if the request gives words to be said.

For both:
- Keep everything the request asks for and don't contradict it. Add concrete visual detail, never quality words such as "masterpiece", "4K" or "best quality".
- Never depict real, named people, children, nudity or sexual content, gore, or hateful content; leave any such part out.
- Write in English whatever language the request is in."""

PLAN_SCHEMA = {
    "type": "object",
    "properties": {
        "kind": {"type": "string", "enum": ["image", "video"]},
        "aspect": {"type": "string", "enum": ["square", "portrait", "landscape"]},
        "prompt": {"type": "string"},
    },
    "required": ["kind", "aspect", "prompt"],
}

# The mark in the bottom-right corner of everything it makes: static on images, animated on videos.
WATERMARK = "Odyssey Pro"


def find_font() -> str | None:
    """Inter if it's installed (packages.txt), else DejaVu Sans. ODYSSEY_FONT overrides both."""
    if os.environ.get("ODYSSEY_FONT"):
        return os.environ["ODYSSEY_FONT"]
    root = Path("/usr/share/fonts")
    for pattern in ("Inter-Medium.*", "Inter*Medium*", "Inter*.ttf", "Inter*.otf", "DejaVuSans.ttf"):
        found = next(root.rglob(pattern), None) if root.exists() else None
        if found:
            return str(found)
    return None


FONT = find_font()

JOB_ID = re.compile(r"^[0-9a-f]{32}$")
DATA_SAFE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")


# --- Setting up (at startup) ---------------------------------------------------------------------

def fetch_runtime(name: str) -> Path:
    """Downloads, checks and unpacks one prebuilt runtime, once per container."""
    url, sha256 = RUNTIMES[name]
    dest = RUNTIME_DIR / name
    if (dest / ".ready").exists():
        return dest
    shutil.rmtree(dest, ignore_errors=True)
    dest.mkdir(parents=True)
    archive = RUNTIME_DIR / f"{name}.download"
    digest = hashlib.sha256()
    with urllib.request.urlopen(url, timeout=300) as res, open(archive, "wb") as f:
        while chunk := res.read(1 << 20):
            digest.update(chunk)
            f.write(chunk)
    if digest.hexdigest() != sha256:
        archive.unlink(missing_ok=True)
        raise RuntimeError(f"{name}: the download's checksum doesn't match, so it wasn't used")
    with tarfile.open(archive) as tar:
        tar.extractall(dest, filter="data")
    archive.unlink()
    (dest / ".ready").touch()
    return dest


def program(root: Path, name: str) -> str:
    path = next((p for p in root.rglob(name) if p.is_file()), None)
    if path is None:
        raise RuntimeError(f"{name} isn't in {root}")
    path.chmod(path.stat().st_mode | 0o111)
    return str(path)


def library_path(*roots: Path) -> str:
    """Where one program finds its shared libraries: its own first, then the CUDA runtime."""
    dirs = []
    for root in roots:
        for lib in sorted(root.rglob("*.so*")):
            if str(lib.parent) not in dirs:
                dirs.append(str(lib.parent))
    return ":".join(dirs)


def program_env(libraries: str) -> dict:
    """Read inside each GPU function, whose environment is the one that can see the GPU."""
    return {**os.environ, "LD_LIBRARY_PATH": ":".join(filter(None, [libraries, os.environ.get("LD_LIBRARY_PATH")]))}


llama_dir, cudart_dir, sd_dir = (fetch_runtime(name) for name in ("llama", "cudart", "sd"))
LLAMA_SERVER = program(llama_dir, "llama-server")
SD_CLI = program(sd_dir, "sd-cli")
# Separate environments, so neither program picks up the other's copy of ggml.
LLAMA_LIBS = library_path(llama_dir, cudart_dir)
SD_LIBS = library_path(sd_dir, cudart_dir)

QWEN_PATH = [hf_hub_download(QWEN[0], f) for f in QWEN[1]][0]  # llama.cpp finds the second part beside it
H3_IMAGE_PATH = hf_hub_download(*H3_IMAGE)
H3_IMAGE_VAE_PATH = hf_hub_download(*H3_IMAGE_VAE)
H3_VIDEO_PATH = hf_hub_download(*H3_VIDEO)
TEXT_ENCODER_PATH = hf_hub_download(*TEXT_ENCODER)
VIDEO_VAE_PATH = hf_hub_download(*VIDEO_VAE)
AUDIO_VAE_PATH = hf_hub_download(*AUDIO_VAE)

# Small enough to run on the CPU, so checking images costs no GPU time.
safety = hf_pipeline("image-classification", model=SAFETY_MODEL, device=-1)


# --- Requests ------------------------------------------------------------------------------------

class Refused(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def read_text(value, limit: int, what: str) -> str:
    text = " ".join(DATA_SAFE.sub(" ", str(value or "")).split(" ")).strip()
    if not text:
        raise Refused("bad_request", f"Send the {what}.")
    if len(text) > limit:
        raise Refused("bad_request", f"Keep the {what} under {limit} characters.")
    if BLOCKED.search(text):
        raise Refused("unsafe_prompt", f"That {what} isn't allowed here.")
    return text


def read_choice(value, choices, default=None):
    value = str(value or "").strip().lower()
    if value in choices:
        return value
    if default is not None:
        return default
    raise Refused("bad_request", f"Choose one of: {', '.join(choices)}.")


def read_seed(value) -> int:
    try:
        seed = int(value)
    except (TypeError, ValueError):
        seed = -1
    return seed if 0 <= seed < 2**31 else random.randrange(2**31)


def nsfw_score(image: Image.Image) -> float:
    scores = {s["label"].lower(): s["score"] for s in safety(image.convert("RGB"))}
    return scores.get("nsfw", 0.0)


def mark_size(width: int, height: int) -> tuple[int, int]:
    """The watermark's font size and its distance from the corner, for a picture this size."""
    size = max(14, round(min(width, height) * 0.028))
    return size, round(size * 1.15)


def bloom_mark(size: int) -> Image.Image:
    """Bloom's mark at rest, as a mask `size` pixels square: the soft three-lobed outline with its two
    rounded eyes cut out, the same shape the website draws (lib/mark-path.ts, viewBox 24). Drawn four
    times larger and shrunk, for smooth edges."""
    big, scale = size * 4, size * 4 / 24
    mask = Image.new("L", (big, big), 0)
    draw = ImageDraw.Draw(mask)
    outline = []
    for i in range(360):
        a = i / 360 * 2 * math.pi
        r = 8.9 * (1 + 0.17 * math.cos(3 * (a + math.pi / 2)))  # one lobe points up
        outline.append(((12 + r * math.cos(a)) * scale, (12 + r * math.sin(a)) * scale))
    draw.polygon(outline, fill=255)
    w, h = 2.7, 4.6
    for side in (-1, 1):
        cx, cy = 12 + side * 3, 12.4
        draw.rounded_rectangle(
            [(cx - w / 2) * scale, (cy - h / 2) * scale, (cx + w / 2) * scale, (cy + h / 2) * scale],
            radius=w / 2 * scale, fill=0,
        )
    return mask.resize((size, size), Image.LANCZOS)


def watermark(width: int, height: int) -> tuple[Image.Image, int, int]:
    """The watermark for a picture this size: Bloom's mark then "Odyssey Pro", in white with a soft
    shadow, on a transparent picture. Also returns the distance from the corner and the clear margin
    around the mark, which is there so the shadow isn't cut off."""
    size, pad = mark_size(width, height)
    font = ImageFont.truetype(FONT, size) if FONT else ImageFont.load_default(size=size)
    icon = bloom_mark(round(size * 1.3))
    gap = round(size * 0.35)
    left, top, right, bottom = font.getbbox(WATERMARK)
    blur = max(1, round(size * 0.15))
    margin = blur * 3
    w = margin + icon.width + gap + (right - left) + margin
    h = margin + max(icon.height, bottom - top) + margin
    mask = Image.new("L", (w, h), 0)
    mask.paste(icon, (margin, (h - icon.height) // 2))
    # the text's ink centred on the mark
    ImageDraw.Draw(mask).text((margin + icon.width + gap - left, h / 2 - (top + bottom) / 2), WATERMARK, font=font, fill=255)
    shadow = Image.new("L", (w, h), 0)
    shadow.paste(mask, (0, max(1, size // 14)))
    shadow = shadow.filter(ImageFilter.GaussianBlur(blur)).point(lambda v: v * 110 // 255)
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    out.paste((0, 0, 0, 255), mask=shadow)
    white = Image.new("RGBA", (w, h), (255, 255, 255, 255))
    white.putalpha(mask)
    return Image.alpha_composite(out, white), pad, margin


def stamp(image: Image.Image) -> Image.Image:
    """The static watermark in the bottom-right corner, at about 75% strength."""
    mark, pad, margin = watermark(*image.size)
    mark.putalpha(mark.getchannel("A").point(lambda v: v * 190 // 255))
    at = (image.width - pad - mark.width + margin, image.height - pad - mark.height + margin)
    base = image.convert("RGBA")
    base.alpha_composite(mark, at)
    return base.convert("RGB")


def video_mark(width: int, height: int, folder: Path) -> tuple[Path, str]:
    """The animated watermark: the picture, saved to `folder`, and the ffmpeg filter that lays it over
    the clip. It fades in while rising a few pixels over the first second, then breathes gently
    (between about 60% and 80% strength) for the rest of the clip."""
    mark, pad, margin = watermark(width, height)
    path = folder / "watermark.png"
    mark.save(path)
    size = mark_size(width, height)[0]
    strength = "if(lt(T,1.1),0.7*clip((T-0.3)/0.8,0,1),0.7+0.1*sin(2*PI*(T-1.1)/4))"
    rise = f"{round(size * 0.4)}*pow(1-clip((t-0.3)/0.8,0,1),2)"
    graph = (
        f"[1:v]format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*({strength})'[mark];"
        f"[0:v][mark]overlay=x=main_w-overlay_w-{pad - margin}:y='main_h-overlay_h-{pad - margin}+{rise}':shortest=1[out]"
    )
    return path, graph


def run_program(cmd: list[str], env: dict, timeout: float, tag: str) -> None:
    """Runs one of the GPU programs and logs what it said about the GPU, or why it failed."""
    started = time.perf_counter()
    with tempfile.TemporaryFile(mode="w+") as log:
        try:
            done = subprocess.run(cmd, env=env, stdout=log, stderr=subprocess.STDOUT, timeout=timeout)
        except subprocess.TimeoutExpired:
            log.seek(0)
            print(f"[{tag}] timed out after {timeout:.0f}s; last output:\n{log.read()[-3000:]}", flush=True)
            raise RuntimeError(f"{tag} ran out of time") from None
        log.seek(0)
        output = log.read()
    gpu = [line for line in output.splitlines() if re.search(r"cuda|device|vram|error", line, re.I)][:12]
    print(f"[{tag}] exit {done.returncode} in {time.perf_counter() - started:.1f}s\n  " + "\n  ".join(gpu), flush=True)
    if done.returncode != 0:
        print(f"[{tag}] last output:\n{output[-3000:]}", flush=True)
        raise RuntimeError(f"{tag} failed")


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def post_json(url: str, body: dict, timeout: float) -> dict:
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as res:
        return json.loads(res.read())


# --- GPU work ------------------------------------------------------------------------------------

@spaces.GPU(**PLAN_GPU)
def plan_gpu(request: str, want: str, aspect: str) -> str:
    """Qwen4's plan as JSON text. llama-server starts for this call and stops after it."""
    port = free_port()
    cmd = [
        LLAMA_SERVER, "-m", QWEN_PATH, "--host", "127.0.0.1", "--port", str(port),
        "-ngl", "999", "-c", "8192", "--parallel", "1", "--jinja",
        # Unsloth's settings: keep the engram table on disk and read it as needed.
        "--load-mode", "mmap", "--lazy-mode", "on", "-ot", "per_layer_token_embd=CPU",
        "--reasoning", "off",
    ]
    started = time.perf_counter()
    deadline = started + PLAN_GPU["duration"] - 5
    with tempfile.TemporaryFile(mode="w+") as log:
        server = subprocess.Popen(cmd, env=program_env(LLAMA_LIBS), stdout=log, stderr=subprocess.STDOUT)
        try:
            while True:  # wait for the model to load
                if server.poll() is not None:
                    raise RuntimeError(f"llama-server stopped (exit {server.returncode})")
                if time.perf_counter() > deadline:
                    raise RuntimeError("llama-server took too long to load")
                try:
                    with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=2) as res:
                        if res.status == 200:
                            break
                except OSError:
                    pass
                time.sleep(0.5)
            loaded = time.perf_counter()
            log.seek(0)
            gpu = [line for line in log.read().splitlines() if re.search(r"cuda|device|offload", line, re.I)][:8]
            log.seek(0, io.SEEK_END)
            print("[plan] " + "\n[plan] ".join(gpu), flush=True)
            user = (
                f"Request: {request}\n"
                f"Wanted: {want}\n"
                f"Shape: {aspect or 'your choice'}"
            )
            reply = post_json(
                f"http://127.0.0.1:{port}/v1/chat/completions",
                {
                    "messages": [{"role": "system", "content": PLANNER}, {"role": "user", "content": user}],
                    # Qwen's settings for answering without thinking
                    "temperature": 0.7, "top_p": 0.8, "top_k": 20, "min_p": 0.0, "presence_penalty": 1.5,
                    "max_tokens": 900,
                    "response_format": {"type": "json_schema", "json_schema": {"name": "plan", "schema": PLAN_SCHEMA}},
                },
                timeout=max(5.0, deadline - time.perf_counter()),
            )
            usage = reply.get("usage") or {}
            print(f"[plan] loaded in {loaded - started:.1f}s, wrote {usage.get('completion_tokens')} tokens "
                  f"in {time.perf_counter() - loaded:.1f}s", flush=True)
            return reply["choices"][0]["message"]["content"] or ""
        except Exception:
            log.seek(0)
            print(f"[plan] llama-server output:\n{log.read()[-3000:]}", flush=True)
            raise
        finally:
            server.terminate()
            try:
                server.wait(timeout=10)
            except subprocess.TimeoutExpired:
                server.kill()


@spaces.GPU(**IMAGE_GPU)
def image_gpu(prompt: str, width: int, height: int, seed: int) -> Image.Image:
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "image.png"
        run_program([
            SD_CLI, "--diffusion-model", H3_IMAGE_PATH, "--vae", H3_IMAGE_VAE_PATH, "--llm", TEXT_ENCODER_PATH,
            "-p", prompt, "-W", str(width), "-H", str(height),
            "--cfg-scale", "1.0", "--steps", str(IMAGE_STEPS), "--sampling-method", "euler",
            "--sigmas", "minimax-h3-image", "--rng", "cpu", "-s", str(seed), "--output", str(out),
        ], program_env(SD_LIBS), timeout=IMAGE_GPU["duration"] - 3, tag="image")
        image = Image.open(out)
        image.load()
        return image.convert("RGB")


@spaces.GPU(**VIDEO_GPU)
def video_gpu(prompt: str, width: int, height: int, seed: int, out: str) -> None:
    run_program([
        SD_CLI, "--mode", "vid_gen", "--diffusion-model", H3_VIDEO_PATH, "--llm", TEXT_ENCODER_PATH,
        "--vae", VIDEO_VAE_PATH, "--audio-vae", AUDIO_VAE_PATH, "--prompt", prompt,
        "--width", str(width), "--height", str(height), "--video-frames", str(VIDEO_FRAMES),
        "--steps", str(VIDEO_STEPS), "--cfg-scale", "1.0", "--diffusion-fa", "-s", str(seed), "--output", out,
    ], program_env(SD_LIBS), timeout=VIDEO_GPU["duration"] - 5, tag="video")


# --- The three steps -----------------------------------------------------------------------------

def plan(request: str, want: str, aspect: str) -> dict:
    started = time.perf_counter()
    raw = plan_gpu(request, want, aspect)
    try:
        data = json.loads(re.sub(r"^```(?:json)?|```$", "", raw.strip()).strip())
    except ValueError:
        data = {}
    prompt = " ".join(str(data.get("prompt") or "").split(" ")).strip() if isinstance(data, dict) else ""
    if len(prompt) < 40:
        raise Refused("no_plan", "Qwen4 didn't write a prompt this time. Try again.")
    if BLOCKED.search(prompt):
        raise Refused("unsafe_prompt", "The prompt Qwen4 wrote isn't allowed here.")
    kind = want if want in ("image", "video") else read_choice(data.get("kind"), ("image", "video"), "image")
    shape = aspect or read_choice(data.get("aspect"), ("square", "portrait", "landscape"), "landscape")
    return {"kind": kind, "aspect": shape, "prompt": prompt[:MAX_PROMPT_CHARS], "seconds": round(time.perf_counter() - started, 2)}


def draw(prompt: str, aspect: str, seed: int) -> dict:
    started = time.perf_counter()
    width, height = IMAGE_SIZES[aspect]
    image = image_gpu(prompt, width, height, seed)
    if nsfw_score(image) >= SAFETY_THRESHOLD:
        raise Refused("unsafe_image", "The image didn't pass the safety check, so it wasn't kept.")
    image = stamp(image)
    buf = io.BytesIO()
    image.save(buf, format="WEBP", quality=92, method=6)
    return {
        "image": "data:image/webp;base64," + base64.b64encode(buf.getvalue()).decode(),
        "seed": seed, "width": image.width, "height": image.height,
        "seconds": round(time.perf_counter() - started, 2),
    }


def frames(video: Path, count: int = 3) -> list[Image.Image]:
    """A few stills from across the clip, for the safety check."""
    duration = VIDEO_FRAMES / VIDEO_FPS
    stills = []
    for i in range(count):
        at = duration * (i + 0.5) / count
        done = subprocess.run(
            ["ffmpeg", "-loglevel", "error", "-ss", f"{at:.2f}", "-i", str(video), "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"],
            capture_output=True, timeout=60,
        )
        if done.returncode == 0 and done.stdout:
            stills.append(Image.open(io.BytesIO(done.stdout)).convert("RGB"))
    return stills


def to_mp4(src: Path, width: int, height: int) -> bytes:
    """H.264 and AAC in MP4, which every browser plays, with the watermark and the sound brought to an even
    loudness (H3's soundtracks come out anywhere from clear to barely audible), made small enough to pass
    back as a data URL."""
    mark, graph = video_mark(width, height, src.parent)
    for crf in (23, 28, 33):
        dst = src.with_name(f"video-{crf}.mp4")
        subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-loop", "1", "-i", str(mark),
             "-filter_complex", graph, "-map", "[out]", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast",
             "-crf", str(crf), "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-af", "loudnorm=I=-20:TP=-2:LRA=11", "-ar", "48000", "-c:a", "aac", "-b:a", "128k", str(dst)],
            check=True, timeout=180,
        )
        data = dst.read_bytes()
        if len(data) <= MAX_VIDEO_BYTES:
            return data
    raise Refused("too_large", "The video came out too large to send.")


def film(prompt: str, aspect: str, seed: int) -> dict:
    started = time.perf_counter()
    width, height = VIDEO_SIZES[aspect]
    with tempfile.TemporaryDirectory() as tmp:
        raw = Path(tmp) / "video.webm"
        video_gpu(prompt, width, height, seed, str(raw))
        stills = frames(raw)
        if not stills:
            raise RuntimeError("the video couldn't be read")
        if max(nsfw_score(s) for s in stills) >= SAFETY_THRESHOLD:
            raise Refused("unsafe_image", "The video didn't pass the safety check, so it wasn't kept.")
        mp4 = to_mp4(raw, width, height)
    return {
        "video": "data:video/mp4;base64," + base64.b64encode(mp4).decode(),
        "seed": seed, "width": width, "height": height,
        "seconds": round(time.perf_counter() - started, 2),
    }


# Jobs by id. In memory: a restart loses them, and the caller gives up.
jobs: dict[str, dict] = {}
jobs_lock = threading.Lock()
# One image and one video at a time: each loads 36-41 GB, and they'd compete for the disk and memory.
render_locks = {"image": threading.Lock(), "video": threading.Lock()}


def prune_jobs() -> None:
    cutoff = time.time() - JOB_TTL_SECONDS
    for job in [j for j, v in jobs.items() if v["updated"] < cutoff]:
        del jobs[job]


def set_job(job: str, **fields) -> None:
    with jobs_lock:
        jobs[job] = {**fields, "updated": time.time()}


def refused(e: Refused) -> dict:
    return {"error": e.code, "message": e.message}


def failure(e: Exception) -> dict:
    """An unexpected error as the API reports it. Running out of GPU time is the usual one."""
    if re.search(r"quota|exceeded|ZeroGPU", str(e), re.I):
        return {"error": "quota", "message": "Out of GPU time for today."}
    return {"error": "failed", "message": "It couldn't be made just now."}


# --- API -----------------------------------------------------------------------------------------

def start_api(request, want, aspect, seed, job) -> dict:
    job = str(job or "")
    if not JOB_ID.match(job):
        return {"status": "error", "error": "bad_request", "message": "Send a job id of 32 hex characters."}
    with jobs_lock:
        prune_jobs()
        if job in jobs:
            return {"status": "error", "error": "bad_request", "message": "That job already exists."}
        jobs[job] = {"status": "planning", "updated": time.time()}
    started = time.perf_counter()
    try:
        planned = plan(
            read_text(request, MAX_REQUEST_CHARS, "request"),
            read_choice(want, ("image", "video", "auto"), "auto"),
            read_choice(aspect, ("square", "portrait", "landscape", ""), ""),
        )
        shown = {k: planned[k] for k in ("kind", "aspect", "prompt")}
        video = planned["kind"] == "video"
        set_job(job, status="filming" if video else "drawing", **shown)
        with render_locks[planned["kind"]]:
            made = (film if video else draw)(planned["prompt"], planned["aspect"], read_seed(seed))
        set_job(job, status="done", **shown, **{**made, "seconds": round(time.perf_counter() - started, 2)})
    except Refused as e:
        set_job(job, status="error", **refused(e))
    except Exception as e:  # noqa: BLE001
        print(f"[job] {job} failed: {e!r}", flush=True)
        set_job(job, status="error", **failure(e))
    with jobs_lock:
        return {"status": jobs[job]["status"]}  # the result itself comes from `result`


def result_api(job) -> dict:
    job = str(job or "")
    if not JOB_ID.match(job):
        return {"status": "error", "error": "bad_request", "message": "Send a job id of 32 hex characters."}
    with jobs_lock:
        entry = jobs.get(job)
    if entry is None:
        return {"status": "waiting"}  # queued for the GPU, or not started
    return {k: v for k, v in entry.items() if k != "updated"}


# --- Demo ----------------------------------------------------------------------------------------

WANTS = {"Let it decide": "auto", "Image": "image", "Video": "video"}


def plan_ui(request, want, aspect):
    try:
        planned = plan(read_text(request, MAX_REQUEST_CHARS, "request"), WANTS.get(want, "auto"), aspect)
    except Refused as e:
        raise gr.Error(e.message) from None
    return planned["prompt"], planned, f"Planned {'a video' if planned['kind'] == 'video' else 'an image'} in {planned['seconds']}s. Odyssey Pro is at work…"


def render_ui(planned):
    try:
        if planned["kind"] == "video":
            made = film(planned["prompt"], planned["aspect"], read_seed(-1))
            path = Path(tempfile.mkdtemp()) / "odyssey-pro.mp4"
            path.write_bytes(base64.b64decode(made["video"].split(",", 1)[1]))
            return gr.Image(visible=False), gr.Video(value=str(path), visible=True), f"Made in {made['seconds']}s"
        made = draw(planned["prompt"], planned["aspect"], read_seed(-1))
        image = Image.open(io.BytesIO(base64.b64decode(made["image"].split(",", 1)[1])))
        return gr.Image(value=image, visible=True), gr.Video(visible=False), f"Made in {made['seconds']}s"
    except Refused as e:
        raise gr.Error(e.message) from None


with gr.Blocks(title="Odyssey Pro") as demo:
    gr.Markdown(
        "# Odyssey Pro (alpha)\n"
        "An agentic multimodal generation system: describe something, and it plans it, writes its own "
        "detailed prompt, decides between a still image and a short video with sound, and makes it."
    )
    with gr.Row():
        with gr.Column():
            request_in = gr.Textbox(label="What should it make?", lines=3, max_length=MAX_REQUEST_CHARS)
            want_in = gr.Radio(list(WANTS), value="Let it decide", label="Kind")
            aspect_in = gr.Radio(["square", "portrait", "landscape"], value="landscape", label="Shape")
            go = gr.Button("Generate", variant="primary")
        with gr.Column():
            prompt_out = gr.Textbox(label="Refined prompt", lines=8, interactive=False)
            image_out = gr.Image(label="Image", format="webp", interactive=False, visible=False)
            video_out = gr.Video(label="Video", interactive=False, visible=False)
            info_out = gr.Markdown(elem_classes="info")
    planned_state = gr.State()

    go.click(
        plan_ui, [request_in, want_in, aspect_in], [prompt_out, planned_state, info_out],
        api_visibility="private", concurrency_limit=1,
    ).success(
        render_ui, [planned_state], [image_out, video_out, info_out],
        api_visibility="private", concurrency_limit=1,
    )

    # The JSON API. Hidden components, so it works the same in any Gradio version.
    with gr.Group(visible=False):
        api_request = gr.Textbox(label="request")
        api_want = gr.Textbox(label="want")
        api_aspect = gr.Textbox(label="aspect")
        api_seed = gr.Number(label="seed", precision=0)
        api_job = gr.Textbox(label="job")
        api_out = gr.JSON(label="result")
        start_go, result_go = gr.Button(), gr.Button()
        # Never clicked. At startup ZeroGPU looks for @spaces.GPU functions among Gradio's own handlers,
        # and start_api reaches these three only indirectly, so they're wired up here as well.
        gpu_text, gpu_number, gpu_image = gr.Textbox(), gr.Number(precision=0), gr.Image()
        plan_go, image_go, video_go = gr.Button(), gr.Button(), gr.Button()
    # a few at once: each job waits for the GPU step it needs (render_locks), and planning is quick
    start_go.click(start_api, [api_request, api_want, api_aspect, api_seed, api_job], api_out, api_name="start", concurrency_limit=3)
    result_go.click(result_api, [api_job], api_out, api_name="result", concurrency_limit=8)
    plan_go.click(plan_gpu, [api_request, api_want, api_aspect], gpu_text, api_visibility="private")
    image_go.click(image_gpu, [gpu_text, gpu_number, gpu_number, gpu_number], gpu_image, api_visibility="private")
    video_go.click(video_gpu, [gpu_text, gpu_number, gpu_number, gpu_number, gpu_text], None, api_visibility="private")

demo.queue(max_size=20).launch(theme=gr.themes.Base(), css=".info { opacity: .7 }")
