"""Qwen4-35B-A3B in llama.cpp: plans each request, and looks at what was made to check it.

Each call starts llama-server, asks one question and stops it again, so Qwen4 only holds the GPU for as
long as that step takes. `budget` is the step's time limit in seconds.
"""

from __future__ import annotations

import base64
import io
import json
import re
import socket
import subprocess
import tempfile
import time
import urllib.request

from PIL import Image

from . import prompts
from .runtime import Runtime, memory_note

# Qwen's settings for answering without thinking; the checker runs cooler, since it's judging.
PLAN_SAMPLING = {"temperature": 0.7, "top_p": 0.8, "top_k": 20, "min_p": 0.0, "presence_penalty": 1.5}
CHECK_SAMPLING = {"temperature": 0.2, "top_p": 0.8, "top_k": 20, "min_p": 0.0, "presence_penalty": 1.0}
# The longest side of the picture Qwen4 looks at: plenty to read a sign, and quick to encode.
CHECK_SIZE = 1024
# ... and of each reference picture, when there are more than two, so they all fit in what it can read at once
REFERENCES_SIZE = 768


class Server:
    """llama-server with Qwen4, for one step. Use as `with Server(rt, budget) as qwen: qwen.ask(...)`."""

    def __init__(self, rt: Runtime, budget: float, tag: str, vision: bool = False):
        self.rt, self.tag, self.vision = rt, tag, vision
        self.memory = memory_note()
        self.started = time.perf_counter()
        self.deadline = self.started + budget - 5
        self.port = free_port()

    def __enter__(self) -> "Server":
        cmd = [
            self.rt.llama_server, "-m", self.rt.qwen, "--host", "127.0.0.1", "--port", str(self.port),
            "-ngl", "999", "-c", "12288", "--parallel", "1", "--jinja",
            # Unsloth's settings: keep the engram table on disk and read it as needed.
            "--load-mode", "mmap", "--lazy-mode", "on", "-ot", "per_layer_token_embd=CPU",
            "--reasoning", "off",
        ]
        if self.vision:
            cmd += ["--mmproj", self.rt.qwen_vision]
        self.log = tempfile.TemporaryFile(mode="w+")
        self.process = subprocess.Popen(cmd, env=self.rt.llama_env(), stdout=self.log, stderr=subprocess.STDOUT)
        try:
            self._wait_until_loaded()
        except BaseException:
            self.__exit__(None, None, None)
            raise
        return self

    def _wait_until_loaded(self) -> None:
        while True:
            if self.process.poll() is not None:
                raise RuntimeError(f"llama-server stopped (exit {self.process.returncode})")
            if time.perf_counter() > self.deadline:
                raise RuntimeError("llama-server took too long to load")
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{self.port}/health", timeout=2) as res:
                    if res.status == 200:
                        break
            except OSError:
                pass
            time.sleep(0.5)
        self.loaded = time.perf_counter()
        self.log.seek(0)
        gpu = [line for line in self.log.read().splitlines() if re.search(r"cuda|device|offload|mmproj|clip", line, re.I)][:10]
        self.log.seek(0, io.SEEK_END)
        print(f"[{self.tag}] loaded in {self.loaded - self.started:.1f}s (before it: {self.memory})\n  "
              + "\n  ".join(gpu), flush=True)

    def ask(self, system: str, user: str | list, schema: dict, max_tokens: int, sampling: dict) -> str:
        """One chat turn whose reply must match `schema`. Returns the reply's text."""
        body = {
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            **sampling,
            "max_tokens": max_tokens,
            "response_format": {"type": "json_schema", "json_schema": {"name": "reply", "schema": schema}},
        }
        req = urllib.request.Request(
            f"http://127.0.0.1:{self.port}/v1/chat/completions",
            data=json.dumps(body).encode(),
            headers={"Content-Type": "application/json"},
        )
        asked = time.perf_counter()
        with urllib.request.urlopen(req, timeout=max(5.0, self.deadline - asked)) as res:
            reply = json.loads(res.read())
        usage = reply.get("usage") or {}
        print(f"[{self.tag}] read {usage.get('prompt_tokens')} tokens and wrote {usage.get('completion_tokens')} "
              f"in {time.perf_counter() - asked:.1f}s", flush=True)
        return reply["choices"][0]["message"]["content"] or ""

    def __exit__(self, kind, error, trace) -> None:
        if error is not None:
            self.log.seek(0)
            print(f"[{self.tag}] llama-server output:\n{self.log.read()[-3000:]}", flush=True)
        self.process.terminate()
        try:
            self.process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            self.process.kill()
        self.log.close()


def plan(rt: Runtime, request: str, want: str, aspect: str, budget: float, project: dict | None = None,
         picture: Image.Image | None = None, references: list[Image.Image] | None = None) -> str:
    """Qwen4's plan for a request, as JSON text (agent.parse_plan reads it). With `project`, it keeps to
    that project's characters, setting and look; with `picture`, it's a video that starts from it; with
    `references`, what's made is based on those pictures."""
    system = "\n\n".join([prompts.PLANNER, *([prompts.PROJECT_RULES] if project else []),
                          *([prompts.START_RULES] if picture is not None else []),
                          *([prompts.REFERENCE_RULES] if references else [])])
    text = f"Request: {request}\nWanted: {want}\nShape: {aspect or 'your choice'}"
    if project:
        text += f"\n\n{prompts.project_text(project)}"
    user: str | list = text
    if picture is not None:
        user = [{"type": "image_url", "image_url": {"url": data_url(picture)}}, {"type": "text", "text": text}]
    elif references:
        user = [*show_references(references), {"type": "text", "text": text}]
    with Server(rt, budget, "plan", vision=isinstance(user, list)) as qwen:
        return qwen.ask(system, user, prompts.plan_schema(bool(references)),
                        max_tokens=1600 if project or references else 1400, sampling=PLAN_SAMPLING)


def check(rt: Runtime, image: Image.Image, items: list[str], prompt: str, budget: float,
          references: list[Image.Image] | None = None) -> str:
    """Qwen4 looks at `image` and checks it against `items`, as JSON text (agent.parse_check reads it), beside
    the `references` it was made from, if there were any."""
    system, user = prompts.CHECKER, []
    if references:
        system += "\n\n" + prompts.CHECK_REFERENCE_RULES
        user = [*show_references(references), {"type": "text", "text": "The generated picture:"}]
    user += [
        {"type": "image_url", "image_url": {"url": data_url(image)}},
        {"type": "text", "text": prompts.check_request(items, prompt)},
    ]
    with Server(rt, budget, "check", vision=True) as qwen:
        return qwen.ask(system, user, prompts.check_schema(len(items)), max_tokens=900, sampling=CHECK_SAMPLING)


def show_references(references: list[Image.Image]) -> list[dict]:
    """The reference pictures as parts of a message, each after its name."""
    size = CHECK_SIZE if len(references) <= 2 else REFERENCES_SIZE
    parts = []
    for i, picture in enumerate(references, 1):
        parts += [{"type": "text", "text": f"<Picture {i}>:"}, {"type": "image_url", "image_url": {"url": data_url(picture, size)}}]
    return parts


def data_url(image: Image.Image, size: int = CHECK_SIZE) -> str:
    picture = image.convert("RGB")
    picture.thumbnail((size, size), Image.LANCZOS)
    buf = io.BytesIO()
    picture.save(buf, format="JPEG", quality=92)
    return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]
