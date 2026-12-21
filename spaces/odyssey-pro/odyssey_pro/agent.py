"""The Odyssey Pro loop: plan the request, make it, check the result against the request, and fix it.

1. Plan. Qwen4 reads the request, decides between an image and a video, writes the prompt, and lists
   the checks: what the request needs to see in the result (subjects and counts, exact words, colours,
   positions, style).
2. Make. H3-Image draws the image. For a video it draws the opening frame first, so the expensive part
   (filming) starts from a picture that has already passed its checks.
3. Check. Qwen4 looks at the picture and checks it against the list. If anything fails, it rewrites the
   prompt to fix just that.
4. Fix. H3-Image draws it again from the rewritten prompt, Qwen4 checks the new picture, and whichever
   picture passes more checks is kept (the first one, on a tie). One fix at most, to save GPU time.
5. For a video, H3 then films the clip starting from the kept picture.

A request can belong to a project: characters, a setting and a look that the plan writes into every
prompt, and checks for, so they stay the same from one thing to the next. And a video can start from a
picture made earlier, which skips steps 2 to 4: Qwen4 looks at the picture to plan what happens next.

`run` yields where it's got to as it goes, and ends with the result. The steps that need a GPU come in
as `Steps`, so the same loop runs on ZeroGPU (app.py) or anywhere else.
"""

from __future__ import annotations

import json
import random
import re
import tempfile
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Iterator

from PIL import Image

from . import media
from .errors import Refused
from .h3 import KEYFRAME_SIZES, PICTURE_SIZES, VIDEO_SIZES
from .prompts import START_FRAME

MAX_REQUEST_CHARS = 1200
# a project, as the website keeps it (lib/playground-projects.ts)
MAX_NAME_CHARS = 60
MAX_SETTING_CHARS = 600
MAX_LOOK_CHARS = 300
MAX_CHARACTERS = 6
MAX_CHARACTER_CHARS = 400
MAX_PROMPT_CHARS = 4000
MAX_CHECK_CHARS = 160
MAX_FIXES = 1

BLOCKED = re.compile(
    r"\b(nude|naked|nsfw|porn\w*|sex(ual|y)?|hentai|erotic\w*|topless|lingerie|undress\w*|gore|gory|"
    r"dismember\w*|decapitat\w*|child\s*abuse|cp)\b",
    re.IGNORECASE,
)
CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")


@dataclass
class Steps:
    """The steps that need a GPU, as functions (app.py gives ZeroGPU's versions)."""

    # (request, want, aspect), then (project, picture) if there's either -> the plan, as JSON text
    plan: Callable[..., str]
    draw: Callable[[str, int, int, int], Image.Image]  # (prompt, width, height, seed) -> picture
    check: Callable[[Image.Image, list[str], str], str]  # (picture, checks, prompt) -> the verdict, as JSON text
    film: Callable[[str, int, int, int, str, str | None], None]  # (prompt, width, height, seed, out, start picture)
    is_unsafe: Callable[[Image.Image], bool] = media.is_unsafe


# --- Reading what Qwen4 wrote --------------------------------------------------------------------

def clean(value, limit: int) -> str:
    return " ".join(CONTROL.sub(" ", str(value or "")).split(" ")).strip()[:limit]


def read_json(raw: str) -> dict:
    try:
        data = json.loads(re.sub(r"^```(?:json)?|```$", "", (raw or "").strip()).strip())
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def choice(value, choices, default: str) -> str:
    value = str(value or "").strip().lower()
    return value if value in choices else default


def parse_plan(raw: str, want: str, aspect: str) -> dict:
    """The plan, checked: {kind, aspect, look, prompt, keyframe, checks}. Refuses one that's unusable."""
    data = read_json(raw)
    prompt = clean(data.get("prompt"), MAX_PROMPT_CHARS)
    if len(prompt) < 40:
        raise Refused("no_plan", "Qwen4 didn't write a prompt this time. Try again.")
    kind = want if want in ("image", "video") else choice(data.get("kind"), ("image", "video"), "image")
    keyframe = clean(data.get("keyframe"), MAX_PROMPT_CHARS) if kind == "video" else ""
    if kind == "video" and len(keyframe) < 40:
        # no opening frame written: start from the scene part of the video prompt
        scene = re.search(r"integrated_multimodal_description:\s*(.*?)(?:\n\s*[a-z_]+:|$)", prompt, re.S)
        keyframe = re.sub(r"\[Shot \d+\]\s*|<Picture 1>", "", scene.group(1) if scene else prompt).strip()
    if BLOCKED.search(prompt) or BLOCKED.search(keyframe):
        raise Refused("unsafe_prompt", "The prompt Qwen4 wrote isn't allowed here.")
    checks = data.get("checks") if isinstance(data.get("checks"), list) else []
    checks = [c for c in (clean(c, MAX_CHECK_CHARS) for c in checks) if c and not BLOCKED.search(c)][:5]
    return {
        "kind": kind,
        "aspect": aspect or choice(data.get("aspect"), ("square", "portrait", "landscape"), "landscape"),
        "look": choice(data.get("look"), ("candid", "polished", "art"), ""),
        "prompt": prompt,
        "keyframe": keyframe,
        "checks": checks,
    }


def parse_check(raw: str, items: list[str]) -> tuple[list[dict], str]:
    """The checker's verdict: one {item, ok, note} per check, and the rewritten prompt ("" if none)."""
    data = read_json(raw)
    results = data.get("checks") if isinstance(data.get("checks"), list) else []
    if len(results) != len(items):
        raise ValueError(f"the checker answered {len(results)} of {len(items)} checks")
    verdict = []
    for item, r in zip(items, results):
        r = r if isinstance(r, dict) else {}
        verdict.append({"item": item, "ok": r.get("ok") is True, "note": clean(r.get("note"), 200)})
    fix = clean(data.get("fix"), MAX_PROMPT_CHARS)
    if len(fix) < 40 or BLOCKED.search(fix) or all(v["ok"] for v in verdict):
        fix = ""
    return verdict, fix


def passed(verdict: list[dict] | None) -> int:
    return sum(v["ok"] for v in verdict or [])


# --- The loop -------------------------------------------------------------------------------------

def read_request(request) -> str:
    text = clean(request, MAX_REQUEST_CHARS + 1)
    if not text:
        raise Refused("bad_request", "Send the request.")
    if len(text) > MAX_REQUEST_CHARS:
        raise Refused("bad_request", f"Keep the request under {MAX_REQUEST_CHARS} characters.")
    if BLOCKED.search(text):
        raise Refused("unsafe_prompt", "That request isn't allowed here.")
    return text


def read_project(value) -> dict | None:
    """A project from its JSON text: {name, setting, look, characters: [{name, description}]}, tidied.
    None if there isn't one, or nothing in it."""
    data = read_json(value) if isinstance(value, str) else value
    if not isinstance(data, dict):
        return None
    characters = data.get("characters") if isinstance(data.get("characters"), list) else []
    characters = [
        {"name": clean(c.get("name"), MAX_NAME_CHARS), "description": clean(c.get("description"), MAX_CHARACTER_CHARS)}
        for c in characters[:MAX_CHARACTERS] if isinstance(c, dict)
    ]
    project = {
        "name": clean(data.get("name"), MAX_NAME_CHARS),
        "setting": clean(data.get("setting"), MAX_SETTING_CHARS),
        "look": clean(data.get("look"), MAX_LOOK_CHARS),
        "characters": [c for c in characters if c["name"] and c["description"]],
    }
    if not (project["setting"] or project["look"] or project["characters"]):
        return None
    if BLOCKED.search(json.dumps(project, ensure_ascii=False)):
        raise Refused("unsafe_prompt", "Something in this project isn't allowed here.")
    return project


def read_seed(value) -> int:
    try:
        seed = int(value)
    except (TypeError, ValueError):
        seed = -1
    return seed if 0 <= seed < 2**31 else random.randrange(2**31)


def read_megapixels(value) -> int:
    """The size a picture was asked for at, in megapixels: one of PICTURE_SIZES, or 16."""
    try:
        mp = int(float(value))
    except (TypeError, ValueError):
        return 16
    return mp if mp in PICTURE_SIZES else 16


def run(steps: Steps, request: str, want: str = "auto", aspect: str = "", seed: int = -1, check: bool = True,
        megapixels: int = 16, project: dict | str | None = None, picture: Image.Image | None = None) -> Iterator[dict]:
    """Makes what `request` asks for, yielding where it's got to:

      {"status": "planning"}
      {"status": "drawing", ...}                                   making the image, or a video's opening frame
      {"status": "checking", ..., "checks": [...], "round": 1|2}   Qwen4 is looking at it
      {"status": "fixing", ..., "fixing": [...]}                   drawing it again, to fix those checks
      {"status": "filming", ...}                                   a video, from the picture that was kept
      {"status": "done", ..., "image": PIL image | "video": MP4 bytes, "seed", "width", "height",
       "seconds", "checks": [{"item", "ok", "note", "fixed"}], "fixed": n}

    where ... is {"kind", "aspect", "prompt"}. An image is `megapixels` big (4, 8 or 16); a video's
    opening frame is always 4 MP. With `picture`, it's a video starting from that, and goes from planning
    straight to filming. Raises Refused for requests it won't make."""
    started = time.perf_counter()
    request = read_request(request)
    want = choice(want, ("image", "video", "auto"), "auto")
    aspect = choice(aspect, ("square", "portrait", "landscape"), "")
    seed = read_seed(seed)
    megapixels = read_megapixels(megapixels)
    project = read_project(project)
    given = picture is not None
    if given:
        want = "video"
        aspect, picture = media.opening_frame(picture, VIDEO_SIZES)
        if steps.is_unsafe(picture):
            raise Refused("unsafe_image", "That picture didn't pass the safety check, so it can't be used.")

    yield {"status": "planning"}
    extras = (project, picture) if project or given else ()
    planned = parse_plan(steps.plan(request, want, aspect, *extras), want, aspect)
    video = planned["kind"] == "video"
    shown = {"kind": planned["kind"], "aspect": planned["aspect"], "prompt": planned["prompt"]}
    items = planned["checks"] if check and not given else []

    # the picture: the image itself, or a video's opening frame
    width, height = (KEYFRAME_SIZES if video else PICTURE_SIZES[megapixels])[planned["aspect"]]
    picture_prompt = planned["keyframe"] if video else planned["prompt"]
    if not given:
        yield {"status": "drawing", **shown}
        picture = steps.draw(picture_prompt, width, height, seed)
        if steps.is_unsafe(picture):
            raise Refused("unsafe_image", "The image didn't pass the safety check, so it wasn't kept.")

    verdict, fixed_items = None, set()
    if items:
        yield {"status": "checking", **shown, "checks": items, "round": 1}
        verdict, fix = ask_checker(steps, picture, items, picture_prompt)
        for _ in range(MAX_FIXES if verdict and fix else 0):
            failing = [v["item"] for v in verdict if not v["ok"]]
            yield {"status": "fixing", **shown, "fixing": failing}
            second_seed = (seed + 1) % 2**31
            try:
                second = steps.draw(fix, width, height, second_seed)
            except Exception as e:  # noqa: BLE001
                print(f"[agent] the fix couldn't be drawn ({e!r}); keeping the first picture", flush=True)
                break
            if steps.is_unsafe(second):
                print("[agent] the fix didn't pass the safety check; keeping the first picture", flush=True)
                break
            yield {"status": "checking", **shown, "checks": items, "round": 2}
            second_verdict, _ = ask_checker(steps, second, items, fix)
            if second_verdict and passed(second_verdict) > passed(verdict):
                fixed_items = {v["item"] for v in second_verdict if v["ok"]} & set(failing)
                picture, picture_prompt, verdict, seed = second, fix, second_verdict, second_seed
                if not video:
                    shown["prompt"] = fix
            print(f"[agent] fix: {passed(verdict)}/{len(items)} checks pass; kept the "
                  f"{'fix' if fixed_items else 'first picture'}", flush=True)

    checks = [{**v, "fixed": v["item"] in fixed_items} for v in verdict or []]
    result = {"status": "done", **shown, "seed": seed, "checks": checks, "fixed": len(fixed_items)}

    if not video:
        picture = media.stamp(picture)
        yield {**result, "image": picture, "width": picture.width, "height": picture.height,
               "seconds": round(time.perf_counter() - started, 2)}
        return

    yield {"status": "filming", **shown}
    width, height = VIDEO_SIZES[planned["aspect"]]
    with tempfile.TemporaryDirectory() as tmp:
        start = Path(tmp) / "start.png"
        picture.save(start)
        raw = Path(tmp) / "video.webm"
        steps.film(f"{START_FRAME}\n\n{planned['prompt']}", width, height, seed, str(raw), str(start))
        stills = media.frames(raw)
        if not stills:
            raise RuntimeError("the video couldn't be read")
        if any(steps.is_unsafe(s) for s in stills):
            raise Refused("unsafe_image", "The video didn't pass the safety check, so it wasn't kept.")
        mp4 = media.to_mp4(raw, width, height)
    yield {**result, "video": mp4, "width": width, "height": height, "seconds": round(time.perf_counter() - started, 2)}


def ask_checker(steps: Steps, picture: Image.Image, items: list[str], prompt: str) -> tuple[list[dict] | None, str]:
    """The checker's verdict, or (None, "") if checking failed: the picture is still good to use."""
    try:
        return parse_check(steps.check(picture, items, prompt), items)
    except Exception as e:  # noqa: BLE001
        print(f"[agent] checking didn't work this time ({e!r}); going on without it", flush=True)
        return None, ""
