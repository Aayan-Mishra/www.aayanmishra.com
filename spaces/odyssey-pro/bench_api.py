"""The bench endpoint for the Odyssey Pro Space, used by odyssey-pro-bench (see INSTALL.md).

It runs one request one of two ways and returns everything the benchmark needs:
  raw   H3-Image draws the request exactly as written: no plan, no check
  loop  Odyssey Pro's own loop (odyssey_pro.agent.run), unchanged, with each GPU step wrapped so the
        endpoint can keep what the loop doesn't return: the first picture as well as the fix, both of
        Qwen4's verdicts, and how long each step took

Pictures come back at full size and unwatermarked, so OCR can read them and a person rating them can't
tell which is Odyssey Pro's. GPU time counts against the caller's token, as with the Space's own API.

POST /gradio_api/call/bench  {"data": [request, variant, aspect, seed, size]}
  variant "raw" or "loop"; aspect "square", "portrait" or "landscape"; seed 0 to 2^31 - 1;
  size "4mp" (the size of a video's opening frame) or "16mp" (the size the site makes)
GET /gradio_api/call/bench/<event_id>  server-sent events; the "complete" event's data is a one-item list:
  {"status": "done", "variant": "raw", "seed", "width", "height", "seconds", "steps": [{"step", "seconds"}],
   "image": data URL}
  {"status": "done", "variant": "loop", ..., "prompt", "checks": [...], "rounds": [{"verdict", "fix"}],
   "fix_prompt", "kept": "first" | "fix", "first": data URL, "second": data URL | None}
  {"status": "error", "error": code, "message"}
"""

from __future__ import annotations

import time
from dataclasses import replace

from odyssey_pro import agent, media
from odyssey_pro.errors import Refused
from odyssey_pro.h3 import IMAGE_SIZES, KEYFRAME_SIZES

SIZES = {"4mp": KEYFRAME_SIZES, "16mp": IMAGE_SIZES}
ASPECTS = ("square", "portrait", "landscape")


def _url(picture) -> str:
    # full size: max_side no smaller than the picture, so webp() doesn't scale it down
    return media.data_url(media.webp(picture, max_side=max(picture.size)), "image/webp")


def _sized(size: str, width: int, height: int) -> tuple[int, int]:
    """The loop asks for its 16 MP size; at 4 MP the bench draws the same shape smaller."""
    for aspect, dims in IMAGE_SIZES.items():
        if dims == (width, height):
            return SIZES[size][aspect]
    return width, height


def bench(steps: agent.Steps, request, variant, aspect, seed, size) -> dict:
    variant = str(variant or "")
    size = size if size in SIZES else "4mp"
    aspect = aspect if aspect in ASPECTS else "square"
    seed = agent.read_seed(seed)
    timings: list[dict] = []
    started = time.perf_counter()

    def timed(name, fn):
        def call(*args):
            t = time.perf_counter()
            try:
                return fn(*args)
            finally:
                timings.append({"step": name, "seconds": round(time.perf_counter() - t, 2)})
        return call

    try:
        request = agent.read_request(request)
        if variant == "raw":
            width, height = SIZES[size][aspect]
            picture = timed("draw", steps.draw)(request, width, height, seed)
            if steps.is_unsafe(picture):
                raise Refused("unsafe_image", "The image didn't pass the safety check.")
            return {"status": "done", "variant": "raw", "seed": seed, "width": picture.width, "height": picture.height,
                    "image": _url(picture), "seconds": round(time.perf_counter() - started, 2), "steps": timings}
        if variant != "loop":
            return {"status": "error", "error": "bad_request", "message": "variant must be raw or loop"}

        drawn: list[dict] = []
        checked: list[dict] = []
        planned: list[str] = []

        def plan(*args):
            raw = timed("plan", steps.plan)(*args)
            planned.append(raw)
            return raw

        def draw(prompt, width, height, s):
            picture = timed("draw", steps.draw)(prompt, *_sized(size, width, height), s)
            drawn.append({"prompt": prompt, "seed": s, "picture": picture.copy()})
            return picture

        def check(picture, items, prompt):
            raw = timed("check", steps.check)(picture, items, prompt)
            try:
                verdict, fix = agent.parse_check(raw, list(items))
            except ValueError:
                verdict, fix = None, ""
            checked.append({"verdict": verdict, "fix": fix})
            return raw

        wrapped = replace(steps, plan=plan, draw=draw, check=check)
        done = None
        for event in agent.run(wrapped, request, "image", aspect, seed):
            if event["status"] == "done":
                done = event
        if not done or not drawn:
            raise RuntimeError("the loop ended without a picture")
        first = drawn[0]
        second = drawn[1] if len(drawn) > 1 else None
        kept = "fix" if second and done["seed"] == second["seed"] else "first"
        return {
            "status": "done", "variant": "loop", "seed": seed,
            "width": first["picture"].width, "height": first["picture"].height,
            "prompt": first["prompt"], "fix_prompt": second["prompt"] if second else "",
            "checks": agent.parse_plan(planned[0], "image", aspect)["checks"],
            "look": agent.parse_plan(planned[0], "image", aspect)["look"],
            "rounds": checked, "kept": kept,
            "first": _url(first["picture"]), "second": _url(second["picture"]) if second else None,
            "seconds": round(time.perf_counter() - started, 2), "steps": timings,
        }
    except Refused as e:
        return {"status": "error", "error": e.code, "message": e.message}
    except Exception as e:  # noqa: BLE001
        print(f"[bench] {variant} failed: {e!r}", flush=True)
        # ZeroGPU raises ZeroGPUQuotaExceeded ("... 180s requested vs. 143s left. Try again in 5:35:15 ...")
        quota = "quota" in type(e).__name__.lower() or "exceeded your" in str(e).lower()
        return {"status": "error", "error": "quota" if quota else "failed", "message": str(e)[:400]}


def register(steps: agent.Steps) -> None:
    """Adds the endpoint. Call it inside app.py's `with gr.Blocks(...) as demo:`."""
    import gradio as gr

    with gr.Group(visible=False):
        inputs = [gr.Textbox(label="request"), gr.Textbox(label="variant"), gr.Textbox(label="aspect"),
                  gr.Number(label="seed", precision=0), gr.Textbox(label="size")]
        out = gr.JSON(label="result")
        go = gr.Button()

    def bench_api(request, variant, aspect, seed, size):
        return bench(steps, request, variant, aspect, seed, size)

    # one at a time: each job holds the GPU for most of its run, and a benchmark runs them in order anyway
    go.click(bench_api, inputs, out, api_name="bench", concurrency_limit=1)
