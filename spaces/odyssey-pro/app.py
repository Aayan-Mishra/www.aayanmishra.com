"""Odyssey Pro on Hugging Face ZeroGPU: an agentic multimodal generation system (alpha), built from quantised GGUFs.

Odyssey Pro plans a request, makes it, checks what it made against the request and fixes what's wrong
(odyssey_pro/agent.py):
  - Qwen4-35B-A3B (Unsloth's UD-Q2_K_XL GGUF, in llama.cpp) plans: image or video, the prompt, and a
    short list of what the result must show. Later it looks at what was made and checks it against
    that list, rewriting the prompt to fix anything that fails.
  - MiniMax-H3-Image (UD-Q6_K_XL) draws the image, or a video's opening frame, and MiniMax-H3 (Q6_K)
    films a short clip with its own soundtrack, starting from that frame. Both run in
    stable-diffusion.cpp and share one Qwen3-VL-32B text encoder (Q4_K_M).

At full precision these models need several hundred GB of GPU memory. Quantised, each step fits on one
ZeroGPU GPU: each step starts its program and loads only what it needs, so the models never have to fit
on the GPU together. This file wires the steps to ZeroGPU and serves the API and the demo.

API (Gradio's HTTP API; send `Authorization: Bearer hf_...` so GPU time counts against that account)

A request runs as a background job, because a video takes minutes: longer than most clients wait.

  POST /gradio_api/call/start   {"data": [request, want, aspect, seed, job, megapixels]}
       want: "image", "video" or "auto" (Qwen4 decides); aspect: "square", "portrait", "landscape" or ""
       (Qwen4 decides); seed: -1 for a random one; job: 32 hex characters you choose; megapixels: an
       image's size, 4, 8 or 16 (the default; a video ignores it).
       Don't wait for this call's result: ask for it with `result`.
  POST /gradio_api/call/start_project
       {"data": [request, want, aspect, seed, job, megapixels, project, picture]}
       The same, for a request that belongs to a project or a video that starts from a picture. project: ""
       or JSON text, {"name", "setting", "look", "characters": [{"name", "description"}]}, kept the same in
       everything made with it; picture: null, or one Odyssey Pro made earlier, uploaded with
       POST /gradio_api/upload and passed as {"path": <uploaded path>, "meta": {"_type": "gradio.FileData"}}.
       With a picture it's always a video, in the picture's shape, and goes from planning to filming.
  POST /gradio_api/call/start_references
       {"data": [request, want, aspect, seed, job, megapixels, project, references, made]}
       The same, for a request with 1 to 4 reference pictures: someone or something to show again, a place, a
       look to borrow, or a picture to change. references: a list of uploads, each as `picture` is above, in
       the order the request means them ("picture 1", "picture 2"). made: "" or a JSON list with true for each
       one Odyssey Pro made (its watermark is cut off). In the project, a character with "picture": 2 is shown in
       the second one, and doesn't need a description. An image is at most 8 MP. Refused with "unsafe_image"
       if one shows someone under 18, a public figure or anything sexual. Each upload is deleted once it's read.
  POST /gradio_api/call/result  {"data": [job]}
       -> [{"status": "waiting"}]                   queued, or no such job
          [{"status": "planning"}]                  Qwen4 is planning it
          [{"status": "drawing" | "filming", "stage", "kind", "aspect", "prompt"}]
              drawing covers the picture (the image, or a video's opening frame) being made, checked and
              fixed; "stage" says which: "drawing", "checking" (with "checks": ["..."] and "round": 1 or 2)
              or "fixing" (with "fixing": ["..."], the checks it's putting right). While filming, "filming".
          [{"status": "done", "kind", "aspect", "prompt", "image": "data:image/webp;base64,..." (a copy at
            most 2048 px on its longest side) and "full": "/gradio_api/file=..." (the full-size original,
            kept a day) or "video": "data:video/mp4;base64,...", "seed", "width", "height" (full size), "seconds",
            "checks": [{"item", "ok", "note", "fixed"}], "fixed": n, "timings": [{"step", "seconds"}]}]
              "timings": how long each step took, waiting for the GPU included
          [{"status": "error", "error": "unsafe_prompt" | "unsafe_image" | "bad_request" | "no_plan" |
            "too_large" | "quota" | "failed", "message": "..."}]
       "checks" is empty if checking didn't work that time; for a video it's about the opening frame.

  POST /gradio_api/call/memory  {"data": []}
       -> [{"memory": "...", "warm": {...}}]: how much is in memory, and the latest batch of model files
          read into it ahead of the GPU steps (odyssey_pro/runtime.py, Warmer)

  Each POST returns {"event_id": "..."}; GET /gradio_api/call/<api>/<event_id> streams server-sent
  events, and the "complete" event's data is the one-item list above. Jobs are kept for 30 minutes,
  in memory: a restart loses them.
"""

from __future__ import annotations

import json
import os
import re
import secrets
import tempfile
import threading
import time
from dataclasses import replace
from pathlib import Path

import gradio as gr
import spaces
from PIL import Image, ImageOps

import bench_api
import odyssey_pro
from odyssey_pro import agent, h3, media, qwen
from odyssey_pro.errors import Refused
from odyssey_pro.runtime import Warmer, memory_note, setup

# ZeroGPU sizes and time limits. `large` is half an RTX Pro 6000 (48 GB); `xlarge` is all of it
# (96 GB) and uses the daily allowance twice as fast. Only time used counts against the allowance, so
# the limits leave room. Measured on this Space:
#   planning: loading Qwen4 (16 GB) takes about 4 s, or 51 s right after a restart; writing the plan 3 to 8 s
#   an image: H3-Image and its text encoder (36 GB) draw 16 MP in about 55 s, and a 4 MP opening frame in
#   about 15 s, loading included
#   a video: 1344x768 takes about 128 s on the full GPU, loading included (too much for half a GPU)
PLAN_GPU = {"size": "large", "duration": 90}
# Checking is planning plus Qwen4's vision projector (0.9 GB) and one picture: 6 to 14 s, loading included.
CHECK_GPU = {"size": "large", "duration": 75}
IMAGE_GPU = {"size": "large", "duration": 120}
VIDEO_GPU = {"size": "xlarge", "duration": 210}

JOB_TTL_SECONDS = 30 * 60
JOB_ID = re.compile(r"^[0-9a-f]{32}$")

# Full-size pictures (up to 16 MP, several MB) are too big to send inside the result, so they're kept here for a
# day and served by Gradio at /gradio_api/file=<path>, under names nobody can guess.
FULL_DIR = Path(tempfile.gettempdir()) / "odyssey-full"
FULL_DIR.mkdir(parents=True, exist_ok=True)
FULL_KEEP_SECONDS = 24 * 3600
FULL_MAX_FILES = 300

RT = setup()
media.load_safety()
# Reads the models into memory ahead of the GPU steps, so they don't spend GPU time reading from disk:
# everything now, then what each job needs as it starts (odyssey_pro/runtime.py)
WARM = Warmer()
WARM.warm("startup", RT.picture_files() + RT.video_files())


# --- GPU steps -----------------------------------------------------------------------------------

@spaces.GPU(**PLAN_GPU)
def plan_gpu(request: str, want: str, aspect: str, project=None, picture=None, references=None) -> str:
    return qwen.plan(RT, request, want, aspect, budget=PLAN_GPU["duration"], project=project, picture=picture,
                     references=references)


@spaces.GPU(**CHECK_GPU)
def check_gpu(image, items, prompt: str, references=None) -> str:
    return qwen.check(RT, image, list(items), prompt, budget=CHECK_GPU["duration"], references=references)


@spaces.GPU(**IMAGE_GPU)
def image_gpu(prompt: str, width, height, seed, references=None):
    return h3.draw(RT, prompt, int(width), int(height), int(seed), budget=IMAGE_GPU["duration"], references=references)


@spaces.GPU(**VIDEO_GPU)
def video_gpu(prompt: str, width, height, seed, out: str, start: str = "") -> None:
    h3.film(RT, prompt, int(width), int(height), int(seed), out, budget=VIDEO_GPU["duration"], start=start or None)


# One image and one video at a time: each loads 36 to 41 GB, and they'd compete for disk and memory.
image_lock, video_lock = threading.Lock(), threading.Lock()


def draw_one(prompt, width, height, seed, references=None):
    with image_lock:
        return image_gpu(prompt, width, height, seed, references)


def film_one(prompt, width, height, seed, out, start):
    with video_lock:
        return video_gpu(prompt, width, height, seed, out, start or "")


STEPS = agent.Steps(plan=plan_gpu, draw=draw_one, check=check_gpu, film=film_one)


def timed(steps: agent.Steps, timings: list[dict]) -> agent.Steps:
    """`steps`, adding how long each call took to `timings`."""
    def wrap(name, fn):
        def call(*args):
            started = time.perf_counter()
            try:
                return fn(*args)
            finally:
                timings.append({"step": name, "seconds": round(time.perf_counter() - started, 2)})
        return call
    return replace(steps, plan=wrap("plan", steps.plan), draw=wrap("draw", steps.draw),
                   check=wrap("check", steps.check), film=wrap("film", steps.film))


def warm_for(job: str, want: str) -> None:
    """Reads what a job is about to need into memory: a picture's models, and a video's when it asks for one."""
    WARM.warm(f"job {job[:6]}", RT.picture_files() + (RT.video_files() if want == "video" else []))


# --- Jobs ----------------------------------------------------------------------------------------

# Jobs by id. In memory: a restart loses them, and the caller gives up.
jobs: dict[str, dict] = {}
jobs_lock = threading.Lock()


def prune_jobs() -> None:
    cutoff = time.time() - JOB_TTL_SECONDS
    for job in [j for j, v in jobs.items() if v["updated"] < cutoff]:
        del jobs[job]


def set_job(job: str, **fields) -> None:
    with jobs_lock:
        jobs[job] = {**fields, "updated": time.time()}


def clear_full() -> None:
    now, kept = time.time(), sorted(FULL_DIR.glob("*.*"), key=lambda p: p.stat().st_mtime)
    for i, old in enumerate(kept):
        if now - old.stat().st_mtime > FULL_KEEP_SECONDS or len(kept) - i >= FULL_MAX_FILES:
            old.unlink(missing_ok=True)


def keep_full(image) -> str:
    """Saves the full-size picture where Gradio serves it, clears out old ones, and returns its path."""
    clear_full()
    path = FULL_DIR / f"{secrets.token_urlsafe(24)}.webp"
    image.save(path, format="WEBP", quality=92, method=4)
    return f"/gradio_api/file={path}"


def keep_clip(video: bytes) -> str:
    """Saves the clip where Gradio serves it (to whoever holds the Space's token: it's private), so
    aayanmishra.com can pass it on to the OdysseyXL Space for 2K upscaling. Returns its path."""
    clear_full()
    path = FULL_DIR / f"{secrets.token_urlsafe(24)}.mp4"
    path.write_bytes(video)
    return f"/gradio_api/file={path}"


def for_api(event: dict) -> dict:
    """An event from the loop as the API reports it: the picture or clip as a data URL. `status` keeps to
    the stages callers from before checking knew (checking and fixing are part of drawing), and `stage`
    says which step it's on."""
    out = dict(event)
    if out["status"] in ("checking", "fixing"):
        out["stage"], out["status"] = out["status"], "drawing"
    elif out["status"] in ("drawing", "filming"):
        out["stage"] = out["status"]
    if "image" in out:
        out["full"] = keep_full(out["image"])
        out["image"] = media.data_url(media.webp(out["image"]), "image/webp")
    if "video" in out:
        out["file"] = keep_clip(out["video"])
        out["video"] = media.data_url(out["video"], "video/mp4")
    return out


def failure(e: Exception) -> dict:
    """An unexpected error as the API reports it. Running out of GPU time is the usual one."""
    if re.search(r"quota|exceeded|ZeroGPU", str(e), re.I):
        return {"error": "quota", "message": "Out of GPU time for today."}
    return {"error": "failed", "message": "It couldn't be made just now."}


MIN_PICTURE_SIDE, MAX_PICTURE_PIXELS = 64, 24_000_000


def open_picture(path) -> Image.Image | None:
    """An uploaded picture (the one a video starts from, or a reference), or None if there isn't one. The
    upload is deleted once it's been read."""
    if not path:
        return None
    try:
        with Image.open(path) as image:
            if min(image.size) < MIN_PICTURE_SIDE or image.width * image.height > MAX_PICTURE_PIXELS:
                raise ValueError(f"{image.width}x{image.height}")
            return ImageOps.exif_transpose(image).convert("RGB")
    except Exception as e:  # noqa: BLE001
        print(f"[job] couldn't open a picture: {e!r}", flush=True)
        raise Refused("bad_request", "That picture couldn't be opened.") from None
    finally:
        Path(path).unlink(missing_ok=True)


def open_references(paths, made) -> list[tuple[Image.Image, bool]]:
    """The uploaded reference pictures, in order, each with whether Odyssey Pro made it. Every upload is
    deleted, even when one of them can't be used."""
    paths = [str(p) for p in paths or []]
    try:
        flags = json.loads(made) if made else []
    except ValueError:
        flags = []
    flags = flags if isinstance(flags, list) else []
    try:
        if len(paths) > h3.MAX_REFERENCES:
            raise Refused("bad_request", f"Use up to {h3.MAX_REFERENCES} reference pictures.")
        return [(open_picture(p), i < len(flags) and flags[i] is True) for i, p in enumerate(paths)]
    finally:
        for p in paths:
            Path(p).unlink(missing_ok=True)


# Uploads are deleted as soon as a job has read them. One whose job never started (the queue was full, say)
# would stay, so anything left in Gradio's folder is cleared after an hour.
UPLOAD_DIR = Path(os.environ.get("GRADIO_TEMP_DIR") or Path(tempfile.gettempdir()) / "gradio")
UPLOAD_KEEP_SECONDS = 3600


def clear_uploads() -> None:
    cutoff = time.time() - UPLOAD_KEEP_SECONDS
    for path in UPLOAD_DIR.rglob("*"):
        try:
            if path.is_file() and path.stat().st_mtime < cutoff:
                path.unlink(missing_ok=True)
        except OSError:
            pass


def keep_clearing_uploads() -> None:
    while True:
        time.sleep(600)
        clear_uploads()


threading.Thread(target=keep_clearing_uploads, name="odyssey-uploads", daemon=True).start()


def start_references_api(request, want, aspect, seed, job, megapixels, project, references, made) -> dict:
    return start_api(request, want, aspect, seed, job, megapixels, project, references=references, made=made)


def start_api(request, want, aspect, seed, job, megapixels=16, project=None, picture=None, references=None, made="") -> dict:
    job = str(job or "")
    if not JOB_ID.match(job):
        return {"status": "error", "error": "bad_request", "message": "Send a job id of 32 hex characters."}
    with jobs_lock:
        prune_jobs()
        if job in jobs:
            return {"status": "error", "error": "bad_request", "message": "That job already exists."}
        jobs[job] = {"status": "planning", "updated": time.time()}
    if picture:
        WARM.warm(f"job {job[:6]}", RT.planning_files() + RT.video_files())
    else:
        warm_for(job, str(want or ""))
    timings: list[dict] = []
    filming_warmed = bool(picture) or str(want or "") == "video"
    try:
        for event in agent.run(timed(STEPS, timings), request, want, aspect, seed, megapixels=megapixels,
                               project=project, picture=open_picture(picture),
                               references=open_references(references, made)):
            if event.get("kind") == "video" and not filming_warmed:  # "auto" turned out to be a video
                WARM.warm(f"job {job[:6]} films", RT.video_files())
                filming_warmed = True
            if event["status"] == "done":
                event = {**event, "timings": list(timings)}
                print(f"[job] {job[:6]} {event['kind']} in {event['seconds']:.0f}s: "
                      + ", ".join(f"{t['step']} {t['seconds']:.1f}s" for t in timings), flush=True)
            set_job(job, **for_api(event))
    except Refused as e:
        set_job(job, status="error", error=e.code, message=e.message)
    except Exception as e:  # noqa: BLE001
        print(f"[job] {job} failed: {e!r}", flush=True)
        set_job(job, status="error", **failure(e))
    with jobs_lock:
        return {"status": jobs[job]["status"]}  # the result itself comes from `result`


def memory_api() -> dict:
    return {"memory": memory_note(), "warm": WARM.last}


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
STAGES = {
    "planning": "Planning…",
    "drawing": "Odyssey Pro is at work…",
    "checking": "Checking its work…",
    "fixing": "Fixing what didn't pass…",
    "filming": "Odyssey Pro is at work…",
}


def checklist(checks: list[dict]) -> str:
    if not checks:
        return ""
    lines = [
        f"- {'✓' if c['ok'] else '✗'} {c['item']}{' (fixed)' if c.get('fixed') else ''}"
        + (f"  \n  <small>{c['note']}</small>" if c.get("note") else "")
        for c in checks
    ]
    return "**Checked its work**\n\n" + "\n".join(lines)


def make_ui(request, want, aspect):
    """The demo: runs the loop and shows each stage as it happens."""
    WARM.warm("demo", RT.picture_files() + (RT.video_files() if want == "Video" else []))
    try:
        for event in agent.run(STEPS, request, WANTS.get(want, "auto"), aspect):
            status = event["status"]
            prompt = event.get("prompt", "")
            if status == "checking":
                yield STAGES[status], prompt, gr.skip(), gr.skip(), "Checking:\n\n" + "\n".join(f"- {c}" for c in event["checks"])
            elif status == "fixing":
                yield STAGES[status], prompt, gr.skip(), gr.skip(), "Fixing:\n\n" + "\n".join(f"- {c}" for c in event["fixing"])
            elif status != "done":
                yield STAGES[status], prompt, gr.skip(), gr.skip(), gr.skip()
            elif event["kind"] == "video":
                path = Path(tempfile.mkdtemp()) / "odyssey-pro.mp4"
                path.write_bytes(event["video"])
                yield (f"Made in {event['seconds']:.0f}s", prompt, gr.Image(visible=False),
                       gr.Video(value=str(path), visible=True), checklist(event["checks"]))
            else:
                yield (f"Made in {event['seconds']:.0f}s", prompt, gr.Image(value=event["image"], visible=True),
                       gr.Video(visible=False), checklist(event["checks"]))
    except Refused as e:
        raise gr.Error(e.message) from None


with gr.Blocks(title="Odyssey Pro") as demo:
    gr.Markdown(
        "# Odyssey Pro (alpha)\n"
        "An agentic multimodal generation system: describe something, and it plans it, decides between a "
        "still image and a short video with sound, makes it, checks the result against what you asked "
        f"for, and fixes what's wrong. Version {odyssey_pro.__version__}."
    )
    with gr.Row():
        with gr.Column():
            request_in = gr.Textbox(label="What should it make?", lines=3, max_length=agent.MAX_REQUEST_CHARS)
            want_in = gr.Radio(list(WANTS), value="Let it decide", label="Kind")
            aspect_in = gr.Radio(["square", "portrait", "landscape"], value="landscape", label="Shape")
            go = gr.Button("Generate", variant="primary")
        with gr.Column():
            info_out = gr.Markdown(elem_classes="info")
            image_out = gr.Image(label="Image", format="webp", interactive=False, visible=False)
            video_out = gr.Video(label="Video", interactive=False, visible=False)
            checks_out = gr.Markdown()
            prompt_out = gr.Textbox(label="Refined prompt", lines=6, interactive=False)

    go.click(
        make_ui, [request_in, want_in, aspect_in], [info_out, prompt_out, image_out, video_out, checks_out],
        api_visibility="private", concurrency_limit=1,
    )

    # The JSON API. Hidden components, so it works the same in any Gradio version.
    with gr.Group(visible=False):
        api_request = gr.Textbox(label="request")
        api_want = gr.Textbox(label="want")
        api_aspect = gr.Textbox(label="aspect")
        api_seed = gr.Number(label="seed", precision=0)
        api_job = gr.Textbox(label="job")
        api_megapixels = gr.Number(label="megapixels", precision=0, value=16)
        api_project = gr.Textbox(label="project")
        api_picture = gr.File(label="picture", type="filepath")
        api_references = gr.File(label="references", type="filepath", file_count="multiple")
        api_made = gr.Textbox(label="made")
        api_out = gr.JSON(label="result")
        start_go, project_go, references_go = gr.Button(), gr.Button(), gr.Button()
        result_go, memory_go = gr.Button(), gr.Button()
        # Never clicked. At startup ZeroGPU looks for @spaces.GPU functions among Gradio's own handlers,
        # and the loop reaches these four only indirectly, so they're wired up here as well.
        gpu_text, gpu_number, gpu_image, gpu_list = gr.Textbox(), gr.Number(precision=0), gr.Image(), gr.JSON()
        plan_go, check_go, image_go, video_go = gr.Button(), gr.Button(), gr.Button(), gr.Button()
    # a few at once: each job waits for the GPU step it needs, and planning and checking are quick
    # (`start` keeps its six inputs: Gradio refuses a call that sends fewer than it has, and the website's
    # plain requests send six)
    start_inputs = [api_request, api_want, api_aspect, api_seed, api_job, api_megapixels]
    start_go.click(start_api, start_inputs, api_out, api_name="start", concurrency_limit=3, concurrency_id="jobs")
    project_go.click(start_api, [*start_inputs, api_project, api_picture], api_out, api_name="start_project",
                     concurrency_limit=3, concurrency_id="jobs")
    references_go.click(start_references_api, [*start_inputs, api_project, api_references, api_made], api_out,
                        api_name="start_references", concurrency_limit=3, concurrency_id="jobs")
    result_go.click(result_api, [api_job], api_out, api_name="result", concurrency_limit=8)
    memory_go.click(memory_api, None, api_out, api_name="memory", concurrency_limit=2)
    plan_go.click(plan_gpu, [api_request, api_want, api_aspect], gpu_text, api_visibility="private")
    check_go.click(check_gpu, [gpu_image, gpu_list, gpu_text], gpu_text, api_visibility="private")
    image_go.click(image_gpu, [gpu_text, gpu_number, gpu_number, gpu_number], gpu_image, api_visibility="private")
    video_go.click(video_gpu, [gpu_text, gpu_number, gpu_number, gpu_number, gpu_text, gpu_text], None, api_visibility="private")
    # For odyssey-pro-bench: raw H3 or the loop, with every picture unwatermarked (see bench_api.py)
    bench_api.register(STEPS)

demo.queue(max_size=20).launch(theme=gr.themes.Base(), css=".info { opacity: .7 }", allowed_paths=[str(FULL_DIR)])
