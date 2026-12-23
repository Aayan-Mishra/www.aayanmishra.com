"""The chat API: checks a request, books the GPU for it, and streams the reply as events.

A request looks like OpenAI's chat completions:

  {"model": "athena-3-14b", "messages": [{"role": "user", "content": "Hi"}],
   "max_tokens": 1024, "temperature": 0.7, "top_p": 0.9, "top_k": 40, "repetition_penalty": 1.0,
   "seed": 7, "stop": ["\\n\\n"]}

Only `model` and `messages` are needed. The events, in order:

  {"type": "start", "model": "athena-3-14b"}             the request is fine, and waiting for a GPU
  {"type": "loaded", "seconds": 6.1, "prompt_tokens": 42}  the model is on the GPU
  {"type": "reasoning", "text": "..."}                   its thinking, for models that think out loud
  {"type": "text", "text": "..."}                        its answer
  {"type": "done", "finish": "stop" | "length" | "time", "message": {"role": "assistant", "content": "...",
   "reasoning": "..."}, "usage": {"prompt_tokens": 42, "completion_tokens": 310}, "seconds": 12.3}

Keep the message in "done": a model can end without ever closing its thinking, and then what was streamed as
"reasoning" is the answer, and is the message's `content`.

Or, at any point, {"type": "error", "error": "bad_request" | "unknown_model" | "not_ready" | "quota" | "failed",
"message": "..."}, which is the last event.
"""

from __future__ import annotations

import random
import re
import time

import spaces

from . import registry
from .runtimes import RUNTIMES, BadChat
from .store import Store
from .text import Splitter

MODELS = registry.load()
STORE = Store(MODELS)

ROLES = ("system", "user", "assistant")
MAX_MESSAGES = 200
MAX_CHARS = 120_000
DEFAULT_MAX_TOKENS = 1024
MAX_GPU_SECONDS = 240
# Stops writing this long before the booked time runs out, so the reply still ends properly.
MARGIN_SECONDS = 5
# Sends what's been written at most this often, not a word at a time.
SEND_EVERY = 0.05


class Refused(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code, self.message = code, message


# --- Checking a request --------------------------------------------------------------------------

def number(request: dict, name: str, default: float, low: float, high: float) -> float:
    value = request.get(name)
    if value is None:
        return default
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value != value:
        raise Refused("bad_request", f"`{name}` must be a number.")
    return min(high, max(low, value))


def parse_messages(messages) -> list[dict]:
    if not isinstance(messages, list) or not messages:
        raise Refused("bad_request", "Send `messages`, a list with at least one message.")
    if len(messages) > MAX_MESSAGES:
        raise Refused("bad_request", f"Send at most {MAX_MESSAGES} messages.")
    out = []
    for m in messages:
        role, content = (m.get("role"), m.get("content")) if isinstance(m, dict) else (None, None)
        if isinstance(content, list):  # OpenAI's other form: a list of parts
            if not all(isinstance(p, dict) and p.get("type") == "text" and isinstance(p.get("text"), str) for p in content):
                raise Refused("bad_request", "These models only read text.")
            content = "".join(p["text"] for p in content)
        if role not in ROLES or not isinstance(content, str):
            raise Refused("bad_request", "Each message needs a `role` (system, user or assistant) and `content`.")
        out.append({"role": role, "content": content})
    if any(m["role"] == "system" for m in out[1:]):
        raise Refused("bad_request", "A system message can only come first.")
    if out[-1]["role"] != "user" or not out[-1]["content"].strip():
        raise Refused("bad_request", "The last message must be the user's, and not empty.")
    if sum(len(m["content"]) for m in out) > MAX_CHARS:
        raise Refused("bad_request", f"Keep the conversation under {MAX_CHARS} characters.")
    return out


def parse(request) -> tuple[registry.LLM, list[dict], dict]:
    if not isinstance(request, dict):
        raise Refused("bad_request", "Send a JSON object.")
    wanted = request.get("model")
    model = MODELS.get(wanted) if isinstance(wanted, str) else None
    if model is None:
        raise Refused("unknown_model", f"There's no model called that. Try one of: {', '.join(MODELS)}.")
    messages = parse_messages(request.get("messages"))
    if model.system and messages[0]["role"] != "system":
        messages = [{"role": "system", "content": model.system}, *messages]
    defaults = model.defaults
    stops = request.get("stop") or []
    stops = [stops] if isinstance(stops, str) else stops
    if not isinstance(stops, list) or len(stops) > 4 or not all(isinstance(s, str) and 0 < len(s) <= 100 for s in stops):
        raise Refused("bad_request", "`stop` can be up to 4 strings of up to 100 characters.")
    seed = request.get("seed")
    options = {
        "max_tokens": int(number(request, "max_tokens", min(DEFAULT_MAX_TOKENS, model.max_output), 1, model.max_output)),
        "temperature": float(number(request, "temperature", defaults.get("temperature", 0.7), 0, 2)),
        "top_p": float(number(request, "top_p", defaults.get("top_p", 1.0), 0.01, 1)),
        "top_k": int(number(request, "top_k", defaults.get("top_k", 50), 0, 1000)),
        "repetition_penalty": float(number(request, "repetition_penalty", defaults.get("repetition_penalty", 1.0), 0.5, 2)),
        "seed": int(number(request, "seed", 0, 0, 2**31 - 1)) if seed is not None else random.randrange(2**31),
        "stop": stops,
    }
    return model, messages, options


# --- On the GPU ----------------------------------------------------------------------------------

def booking(model_id: str, messages: list[dict], options: dict) -> int:
    """How much GPU time to ask for. A shorter booking gets a GPU sooner, and only the time used is charged."""
    model = MODELS[model_id]
    return int(min(MAX_GPU_SECONDS, model.load_seconds + options["max_tokens"] / model.tokens_per_second + MARGIN_SECONDS))


def run(model_id: str, messages: list[dict], options: dict):
    """Runs in the GPU's own process. A refusal is sent as an event, because an exception there would throw
    away the process, and the loaded model with it."""
    started = time.perf_counter()
    model = MODELS[model_id]
    deadline = started + booking(model_id, messages, options) - MARGIN_SECONDS
    try:
        yield from RUNTIMES[model.runtime](model, STORE.path(model)).stream(messages, options, deadline)
    except BadChat as e:
        yield {"refused": str(e)}


# A GPU's size is fixed when a function is decorated, so there's one for each.
@spaces.GPU(size="large", duration=booking)
def run_large(model_id: str, messages: list[dict], options: dict):
    yield from run(model_id, messages, options)


@spaces.GPU(size="xlarge", duration=booking)
def run_xlarge(model_id: str, messages: list[dict], options: dict):
    yield from run(model_id, messages, options)


# --- The API -------------------------------------------------------------------------------------

def models_api() -> list[dict]:
    return [{**m.public(), "status": STORE.state(m.id)} for m in MODELS.values()]


def chat_api(request):
    started = time.perf_counter()
    try:
        model, messages, options = parse(request)
        status = STORE.state(model.id)
        if status["stage"] != "ready":
            raise Refused("not_ready", f"{model.name} isn't ready yet ({' '.join(filter(None, status.values()))}).")
        yield {"type": "start", "model": model.id}
        STORE.warm(model)  # before the GPU is booked, so it isn't kept waiting for the disk
        yield from reply(model, messages, options, started)
    except Refused as e:
        yield {"type": "error", "error": e.code, "message": e.message}
    except Exception as e:  # noqa: BLE001
        print(f"[llm] failed: {e!r}", flush=True)
        if re.search(r"quota|exceeded", str(e), re.I):
            yield {"type": "error", "error": "quota", "message": "Out of GPU time for today."}
        else:
            yield {"type": "error", "error": "failed", "message": "The model couldn't answer just now."}


def reply(model: registry.LLM, messages: list[dict], options: dict, started: float):
    raw = (run_xlarge if model.gpu == "xlarge" else run_large)(model.id, messages, options)
    split = Splitter(model.reasoning, options["stop"])
    said = {"reasoning": "", "text": ""}
    waiting: list[tuple[str, str]] = []
    sent = time.perf_counter()
    usage = {"prompt_tokens": 0, "completion_tokens": 0}
    finish = "stop"

    def flush():
        """What's waiting, with neighbours of the same kind joined up."""
        nonlocal sent
        joined: list[list[str]] = []
        for kind, text in waiting:
            if joined and joined[-1][0] == kind:
                joined[-1][1] += text
            else:
                joined.append([kind, text])
        waiting.clear()
        sent = time.perf_counter()
        for kind, text in joined:
            said[kind] += text
            yield {"type": kind, "text": text}

    try:
        for event in raw:
            if "refused" in event:
                raise Refused("bad_request", event["refused"])
            if "prompt_tokens" in event:
                usage["prompt_tokens"] = event["prompt_tokens"]
                split = Splitter(model.reasoning, options["stop"], thinking=event["thinking"])
                yield {"type": "loaded", "seconds": event["load_seconds"], "prompt_tokens": event["prompt_tokens"]}
            elif "text" in event:
                usage["completion_tokens"] += 1  # close enough if it's stopped early; the runtime's count replaces it
                waiting += split.feed(event["text"])
                if split.stopped:
                    break
                if time.perf_counter() - sent >= SEND_EVERY:
                    yield from flush()
            elif "finish" in event:
                finish = event["finish"]
                usage["completion_tokens"] = event["completion_tokens"]
    finally:
        raw.close()  # frees the GPU, also when the caller has gone away
    waiting += split.finish()
    yield from flush()
    if finish == "stop" and not said["text"].strip():
        # It opened its thinking, never closed it, and ended there: that was the answer
        said = {"reasoning": "", "text": said["reasoning"]}
    yield {
        "type": "done",
        "finish": finish,
        "message": {"role": "assistant", "content": said["text"].rstrip(),
                    **({"reasoning": said["reasoning"].rstrip()} if model.reasoning else {})},
        "usage": usage,
        "seconds": round(time.perf_counter() - started, 1),
    }
