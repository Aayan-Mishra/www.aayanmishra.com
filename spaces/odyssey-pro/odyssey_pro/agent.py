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

A request can also bring reference pictures: someone or something to show again, a place, a look to borrow,
or a picture to change. Qwen4 looks at them to plan, and refuses ones that can't be used; H3-Image draws from
them (for a video, the opening frame, which the clip then follows); and Qwen4 compares the result with them.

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
from .h3 import KEYFRAME_SIZES, MAX_REFERENCES, PICTURE_SIZES, REFERENCE_MEGAPIXELS, VIDEO_SIZES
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

# why reference pictures can't be used, by what the planner said about them (prompts.CONCERNS)
CONCERNS = {
    "child": "Reference pictures can't show anyone who is, or looks, under 18.",
    "intimate": "Reference pictures can't show nudity or anything sexual.",
    "famous": "Reference pictures can't show public figures.",
    "harm": "That can't be made with a picture of a real person.",
}


@dataclass
class Steps:
    """The steps that need a GPU, as functions (app.py gives ZeroGPU's versions)."""

    # (request, want, aspect), then (project, picture, references) if there's any -> the plan, as JSON text
    plan: Callable[..., str]
    draw: Callable[..., Image.Image]  # (prompt, width, height, seed), then (references) if any -> picture
    check: Callable[..., str]  # (picture, checks, prompt), then (references) if any -> the verdict, as JSON text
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


def name_references(prompt: str, count: int, optional: frozenset = frozenset()) -> str:
    """An image prompt with its reference pictures named the way H3-Image expects, <Picture 1>, and each of
    the `count` there are mentioned: one that isn't would hardly be used. The `optional` ones, which show a
    project's characters, may be left out: the character isn't in every picture."""
    def named(m: re.Match) -> str:
        return f"<Picture {m[1]}>" if 1 <= int(m[1]) <= count else "the picture"
    prompt = re.sub(r"<?\bPicture (\d+)\b>?", named, prompt, flags=re.I)
    missing = [f"<Picture {n}>" for n in range(1, count + 1)
               if n not in optional and f"<Picture {n}>" not in prompt]
    return f"The main subject of {' and '.join(missing)} appears, looking the same. {prompt}" if missing else prompt


def plain(prompt: str) -> str:
    """An image prompt as people read it, without the brackets the model needs."""
    return re.sub(r"<Picture (\d+)>", r"picture \1", prompt)


def parse_plan(raw: str, want: str, aspect: str, references: int = 0, optional: frozenset = frozenset()) -> dict:
    """The plan, checked: {kind, aspect, look, prompt, keyframe, checks}. Refuses one that's unusable, or
    whose reference pictures (there are `references` of them; see name_references for `optional`) can't be
    used."""
    data = read_json(raw)
    if references and data.get("concern") != "none":
        if data.get("concern") in CONCERNS:
            raise Refused("unsafe_image", CONCERNS[data["concern"]])
        raise Refused("no_plan", "Qwen4 couldn't look at the reference pictures this time. Try again.")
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
    if references and kind == "video":
        keyframe = name_references(keyframe, references, optional)
        # the video model only knows its opening frame, <Picture 1>
        prompt = re.sub(r"<Picture (?!1>)\d+>", "<Picture 1>", prompt)
    elif references:
        prompt = name_references(prompt, references, optional)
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


def read_project(value, references: int = 0) -> dict | None:
    """A project from its JSON text: {name, setting, look, characters: [{name, description, picture}]}, tidied.
    A character's `picture` says which of the request's reference pictures (there are `references`) shows them,
    counting from 1; one with a picture doesn't need a description. None if there isn't a project, or nothing
    in it."""
    data = read_json(value) if isinstance(value, str) else value
    if not isinstance(data, dict):
        return None
    characters = data.get("characters") if isinstance(data.get("characters"), list) else []
    characters = [
        {"name": clean(c.get("name"), MAX_NAME_CHARS), "description": clean(c.get("description"), MAX_CHARACTER_CHARS),
         **({"picture": c["picture"]} if type(c.get("picture")) is int and 1 <= c["picture"] <= references else {})}
        for c in characters[:MAX_CHARACTERS] if isinstance(c, dict)
    ]
    project = {
        "name": clean(data.get("name"), MAX_NAME_CHARS),
        "setting": clean(data.get("setting"), MAX_SETTING_CHARS),
        "look": clean(data.get("look"), MAX_LOOK_CHARS),
        "characters": [c for c in characters if c["name"] and (c["description"] or "picture" in c)],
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
        megapixels: int = 16, project: dict | str | None = None, picture: Image.Image | None = None,
        references: list[tuple[Image.Image, bool]] | None = None) -> Iterator[dict]:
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
    straight to filming. With `references`, each a picture and whether Odyssey Pro made it, what's made is
    based on them, and an image is at most 8 MP. Raises Refused for requests it won't make."""
    started = time.perf_counter()
    request = read_request(request)
    want = choice(want, ("image", "video", "auto"), "auto")
    aspect = choice(aspect, ("square", "portrait", "landscape"), "")
    seed = read_seed(seed)
    megapixels = read_megapixels(megapixels)
    project = read_project(project, len(references or []))
    given = picture is not None
    if given:
        want = "video"
        aspect, picture = media.opening_frame(picture, VIDEO_SIZES)
        if steps.is_unsafe(picture):
            raise Refused("unsafe_image", "That picture didn't pass the safety check, so it can't be used.")

    if references and (given or len(references) > MAX_REFERENCES):
        raise Refused("bad_request", "A video that starts from a picture can't use reference pictures too." if given
                      else f"Use up to {MAX_REFERENCES} reference pictures.")
    references = [media.reference(p, made) for p, made in references or []]
    if any(steps.is_unsafe(r) for r in references):
        raise Refused("unsafe_image", "A reference picture didn't pass the safety check, so it can't be used.")
    if references:
        megapixels = min(megapixels, REFERENCE_MEGAPIXELS)
    shared = (references,) if references else ()  # for each step that works from them
    cast = frozenset(c["picture"] for c in (project or {}).get("characters", []) if "picture" in c)

    yield {"status": "planning"}
    extras = (project, picture, *shared) if project or given or references else ()
    planned = parse_plan(steps.plan(request, want, aspect, *extras), want, aspect, len(references), cast)
    video = planned["kind"] == "video"
    shown = {"kind": planned["kind"], "aspect": planned["aspect"],
             "prompt": plain(planned["prompt"]) if references and not video else planned["prompt"]}
    items = planned["checks"] if check and not given else []

    # the picture: the image itself, or a video's opening frame
    width, height = (KEYFRAME_SIZES if video else PICTURE_SIZES[megapixels])[planned["aspect"]]
    picture_prompt = planned["keyframe"] if video else planned["prompt"]
    if not given:
        yield {"status": "drawing", **shown}
        picture = steps.draw(picture_prompt, width, height, seed, *shared)
        if steps.is_unsafe(picture):
            raise Refused("unsafe_image", "The image didn't pass the safety check, so it wasn't kept.")

    verdict, fixed_items = None, set()
    if items:
        yield {"status": "checking", **shown, "checks": items, "round": 1}
        verdict, fix = ask_checker(steps, picture, items, picture_prompt, references, cast)
        for _ in range(MAX_FIXES if verdict and fix else 0):
            failing = [v["item"] for v in verdict if not v["ok"]]
            yield {"status": "fixing", **shown, "fixing": failing}
            second_seed = (seed + 1) % 2**31
            try:
                second = steps.draw(fix, width, height, second_seed, *shared)
            except Exception as e:  # noqa: BLE001
                print(f"[agent] the fix couldn't be drawn ({e!r}); keeping the first picture", flush=True)
                break
            if steps.is_unsafe(second):
                print("[agent] the fix didn't pass the safety check; keeping the first picture", flush=True)
                break
            yield {"status": "checking", **shown, "checks": items, "round": 2}
            second_verdict, _ = ask_checker(steps, second, items, fix, references, cast)
            if second_verdict and passed(second_verdict) > passed(verdict):
                fixed_items = {v["item"] for v in second_verdict if v["ok"]} & set(failing)
                picture, picture_prompt, verdict, seed = second, fix, second_verdict, second_seed
                if not video:
                    shown["prompt"] = plain(fix) if references else fix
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


def ask_checker(steps: Steps, picture: Image.Image, items: list[str], prompt: str,
                references: list[Image.Image] | None = None, cast: frozenset = frozenset()) -> tuple[list[dict] | None, str]:
    """The checker's verdict, or (None, "") if checking failed: the picture is still good to use."""
    try:
        verdict, fix = parse_check(steps.check(picture, items, prompt, *([references] if references else [])), items)
        return verdict, name_references(fix, len(references), cast) if fix and references else fix
    except Exception as e:  # noqa: BLE001
        print(f"[agent] checking didn't work this time ({e!r}); going on without it", flush=True)
        return None, ""
