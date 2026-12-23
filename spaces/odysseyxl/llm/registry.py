"""The language models this Space serves, from llms.json."""

from __future__ import annotations

import json
import re
from dataclasses import dataclass, field, fields
from pathlib import Path

FILE = Path(__file__).resolve().parent.parent / "llms.json"
RUNTIMES = ("transformers", "llama.cpp")
TOOLS = ("calculator",)
SIZES = ("large", "xlarge")


@dataclass(frozen=True)
class LLM:
    id: str
    name: str
    repo: str
    # the exact commit, so a later push to the repo can't change (or break) what's served
    revision: str
    about: str = ""
    # a GGUF file in the repo. Without one, the whole repo is loaded with Transformers.
    file: str = ""
    # "transformers" or "llama.cpp". Worked out from `file` when left out.
    runtime: str = ""
    # the most tokens a conversation and its reply may take together
    context: int = 8192
    max_output: int = 4096
    # what the model writes around its thinking, e.g. ["<think>", "</think>"], if it thinks out loud
    reasoning: tuple[str, str] | None = None
    # The tools it can use (tools.py), e.g. ["calculator"], if its chat template knows about tools
    tools: tuple[str, ...] = ()
    # what the model writes around a call to one
    tool_call: tuple[str, str] = ("<tool_call>", "</tool_call>")
    # the system message for a conversation that doesn't start with one of its own
    system: str = ""
    # sampling settings used when a request doesn't give its own
    defaults: dict = field(default_factory=dict)
    # "large" has 48 GB of GPU memory. "xlarge" has 96 GB, and uses GPU time twice as fast.
    gpu: str = "large"
    dtype: str = "bfloat16"
    # Runs the repo's own modelling code, for an architecture Transformers doesn't have yet.
    # Only for repos whose code you've read: `revision` pins it.
    custom_code: bool = False
    # cautious guesses, for how much GPU time to book. Only the time used is charged.
    load_seconds: int = 40
    tokens_per_second: float = 20.0

    def __post_init__(self) -> None:
        if not re.fullmatch(r"[a-z0-9][a-z0-9.-]{0,63}", self.id):
            raise ValueError(f"id {self.id!r}: use lower-case letters, digits, dots and dashes")
        if not re.fullmatch(r"[0-9a-f]{40}", self.revision):
            raise ValueError("revision: give the full commit id (40 characters)")
        object.__setattr__(self, "runtime", self.runtime or ("llama.cpp" if self.file.endswith(".gguf") else "transformers"))
        if self.runtime not in RUNTIMES:
            raise ValueError(f"runtime {self.runtime!r}: use one of {', '.join(RUNTIMES)}")
        if self.runtime == "llama.cpp" and not self.file:
            raise ValueError("llama.cpp needs `file`, the GGUF to run")
        if self.gpu not in SIZES:
            raise ValueError(f"gpu {self.gpu!r}: use one of {', '.join(SIZES)}")
        for name in ("reasoning", "tool_call"):
            if (markers := getattr(self, name)) is not None:
                markers = tuple(markers)
                if len(markers) != 2 or not all(isinstance(m, str) and m for m in markers):
                    raise ValueError(f"{name}: give the two markers, before and after")
                object.__setattr__(self, name, markers)
        if not isinstance(self.tools, (list, tuple)) or any(t not in TOOLS for t in self.tools):
            raise ValueError(f"tools: give a list of any of {', '.join(TOOLS)}")
        object.__setattr__(self, "tools", tuple(self.tools))
        if not 0 < self.max_output < self.context:
            raise ValueError("max_output must be less than context")
        if self.load_seconds <= 0 or self.tokens_per_second <= 0:
            raise ValueError("load_seconds and tokens_per_second must be above 0")

    def public(self) -> dict:
        """What callers are told about it."""
        return {
            "id": self.id,
            "name": self.name,
            "about": self.about,
            "repo": self.repo,
            "context": self.context,
            "max_output": self.max_output,
            "reasoning": self.reasoning is not None,
            "tools": list(self.tools),
            "system": self.system,
            "defaults": self.defaults,
        }


def load(path: Path = FILE) -> dict[str, LLM]:
    """The models by id, in the file's order. An entry with a mistake in it is left out and logged, so it
    can't take the others down."""
    known = {f.name for f in fields(LLM)}
    models: dict[str, LLM] = {}
    for i, entry in enumerate(json.loads(path.read_text())):
        try:
            if unknown := set(entry) - known:
                raise ValueError(f"unknown settings: {', '.join(sorted(unknown))}")
            model = LLM(**entry)
            if model.id in models:
                raise ValueError(f"id {model.id!r} is used twice")
            models[model.id] = model
        except (TypeError, ValueError) as e:
            name = entry.get("id", i) if isinstance(entry, dict) else i
            print(f"[llm] llms.json entry {name} was left out: {e}", flush=True)
    return models
