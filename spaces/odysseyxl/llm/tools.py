"""Tools a model can use while it writes a reply.

A model asks for one by writing a call, in the format its chat template taught it:

  <tool_call>
  {"name": "calculator", "arguments": {"expression": "17 * 24"}}
  </tool_call>

`converse` keeps the call out of the reply, runs the tool, gives the model the result and lets it carry on, all in
the same turn on the GPU, so the model is only loaded once. A call that makes no sense isn't an error for the
caller: the model is told what was wrong, and can try again.

To give a model tools, set `tools` in its llms.json entry (and `tool_call`, if it marks its calls some other way).
Its chat template has to know about tools. To add a tool, add it to TOOLS. They run in the GPU's process while the
GPU waits, so only for things that take a moment: nothing that goes on the internet.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass

from .calculator import Unworkable, calculate
from .registry import LLM
from .runtimes import BadChat
from .text import held

# How many times a model can stop to use tools in one reply, and how many calls it can make each time.
MAX_TURNS = 8
MAX_CALLS = 8
# After this many turns in a row where nothing worked, it answers without them.
MAX_FAILED = 3


@dataclass(frozen=True)
class Tool:
    description: str
    parameters: dict
    # Gives back what the model is told. Raises Unworkable, with a message for the model, if it can't.
    run: Callable[[dict], str]
    # Added to the system message. Models read a tool's description to see how to use it, but this decides when.
    advice: str = ""


def calculator(arguments: dict) -> str:
    # the right name for it, or the only thing there is
    sums = [arguments["expression"]] if "expression" in arguments else list(arguments.values())
    if len(sums) != 1 or isinstance(sums[0], bool) or not isinstance(sums[0], (str, int, float)):
        raise Unworkable('Send one sum, like {"expression": "17 * 24"}.')
    return calculate(str(sums[0]))


TOOLS = {
    "calculator": Tool(
        "Works out a sum exactly, or solves an equation. Put the numbers into the formula first, since it doesn't know what "
        "letters stand for. The user doesn't see its results or errors, so don't talk about them: put the result in your "
        "answer.",
        {
            "type": "object",
            "properties": {
                "expression": {
                    "type": "string",
                    "description": "One sum in numbers, not letters or units, such as (1249.50 * 12) / 7 or 15% of 240 or "
                                   "800 * (1 + 3%/4)^20. Or one equation with one unknown, such as 2x^2 + 5x = 1. It knows "
                                   "+ - * / ^ ! % and brackets, sqrt, ln, log(x, base), sin(30 deg) or sin(0.5 rad), "
                                   "degrees(atan(0.75)), round(x, places), nCr, nPr, gcd, lcm, mean, pi and e.",
                },
            },
            "required": ["expression"],
        },
        calculator,
        # The method comes first because, told only to use it, Athena skipped its working and sent the wrong sum.
        "You have a calculator. When an answer needs arithmetic, first write out the method in words, with the formula. "
        "Then call the calculator for every calculation, even inside a longer worked answer, with the numbers from the "
        "question so nothing is rounded on the way. Never work out numbers yourself.",
    ),
}


def spec(name: str) -> dict:
    """The tool as chat templates expect it (OpenAI's format)."""
    tool = TOOLS[name]
    return {"type": "function", "function": {"name": name, "description": tool.description, "parameters": tool.parameters}}


def use(name: str, arguments: dict, allowed: list[str]) -> tuple[str, bool]:
    """What the model is told, and whether it worked."""
    if name not in allowed:
        return f"Error: there's no tool called {name[:60]!r}. You have: {', '.join(allowed)}.", False
    try:
        return TOOLS[name].run(arguments), True
    except Unworkable as e:
        return f"Error: {e} Fix this and call the calculator again." if name == "calculator" else f"Error: {e}", False
    except Exception as e:  # noqa: BLE001  (a tool's own mistake shouldn't cost the whole reply)
        print(f"[llm] {name} failed on {str(arguments)[:200]}: {e!r}", flush=True)
        return "Error: that didn't work.", False


def advise(messages: list[dict], allowed: list[str]) -> list[dict]:
    """The conversation, with what the model should know about its tools in the system message."""
    advice = "\n\n".join(filter(None, (TOOLS[name].advice for name in allowed)))
    if messages[0]["role"] == "system":
        return [{**messages[0], "content": f"{messages[0]['content']}\n\n{advice}"}, *messages[1:]]
    return [{"role": "system", "content": advice}, *messages]


class Calls:
    """Takes the calls out of a model's output as it streams. `feed` gives back the text around them."""

    def __init__(self, markers: tuple[str, str]):
        self.open, self.close = markers
        self.inside = False
        self.buf = ""
        self.found: list[str] = []
        # it has made its calls and started writing something else, such as a result of its own
        self.over = False

    def feed(self, piece: str) -> str:
        self.buf += piece
        out = ""
        while not self.over:
            mark = self.close if self.inside else self.open
            at = self.buf.find(mark)
            if self.inside and 0 <= (again := self.buf.find(self.open)) and (at < 0 or again < at):
                # it opened the next call without closing this one
                if self.buf[:again].strip():
                    self.found.append(self.buf[:again])
                self.buf = self.buf[again + len(self.open):]
                continue
            if at < 0:
                if not self.inside:
                    keep = held(self.buf, [mark])
                    out += self._outside(self.buf[: len(self.buf) - keep])
                    self.buf = self.buf[len(self.buf) - keep:]
                break
            if self.inside:
                self.found.append(self.buf[:at])
            else:
                out += self._outside(self.buf[:at])
            self.buf = self.buf[at + len(mark):]
            self.inside = not self.inside
        return out

    def finish(self, ended: bool) -> str:
        """The text still held back at the end. `ended`: the model stopped by itself, so a call it didn't close
        is still a call."""
        if self.over:
            return ""
        if self.inside:
            if ended and self.buf.strip():
                self.found.append(self.buf)
            return ""
        return self._outside(self.buf)

    def _outside(self, text: str) -> str:
        if not self.found:
            return text
        self.over = self.over or bool(text.strip())
        return ""


def read(call: str) -> tuple[str, dict] | None:
    """A call's name and arguments, or None if it can't be read."""
    try:
        got = json.loads(call, strict=False)
        got = got[0] if isinstance(got, list) and len(got) == 1 else got
        name, arguments = got["name"], got.get("arguments", got.get("parameters", {}))
        arguments = json.loads(arguments, strict=False) if isinstance(arguments, str) else arguments
    except (ValueError, KeyError, TypeError, AttributeError, RecursionError):
        return None
    return (name, arguments) if isinstance(name, str) and isinstance(arguments, dict) else None


def converse(engine, model: LLM, messages: list[dict], options: dict, deadline: float):
    """`engine.stream`, going round again each time the model uses a tool. Adds one kind of event:

      {"tool": {"name": "calculator", "input": {"expression": "17 * 24"}, "output": "408", "ok": True}}

    and sends "prompt_tokens" again as each round starts."""
    allowed = options["tools"]
    if not allowed:
        yield from engine.stream(messages, options, deadline)
        return
    advised = advise(messages, allowed)
    since: list[dict] = []  # its calls and their results
    written = failed = 0
    for turn in range(MAX_TURNS + 1):
        last = turn == MAX_TURNS or failed == MAX_FAILED  # answers with what it has
        calls = Calls(model.tool_call)
        said, pieces, count, finish = "", 0, None, "stop"
        stream = engine.stream([*(messages if last else advised), *since], {**options, "max_tokens": options["max_tokens"] - written}, deadline,
                               [] if last else [spec(name) for name in allowed])
        try:
            for event in stream:
                if "text" in event:
                    pieces += 1
                    if text := calls.feed(event["text"]):
                        said += text
                        yield {"text": text}
                    if calls.over:
                        break
                elif "finish" in event:
                    finish, count = event["finish"], event["completion_tokens"]
                else:
                    yield event
        except BadChat:
            if turn == 0:
                raise
            finish, count = "length", 0  # the results made it too long to go on
        finally:
            stream.close()
        written += pieces if count is None else count
        if text := calls.finish(ended=finish == "stop"):
            said += text
            yield {"text": text}
        if finish == "stop" and calls.found and not last and written >= options["max_tokens"]:
            finish = "length"
        if finish != "stop" or not calls.found or last:
            yield {"finish": finish, "completion_tokens": written}
            return

        asked = [(call.strip(), read(call)) for call in calls.found[:MAX_CALLS]]
        readable = [got for _, got in asked if got]
        broken = [f"{model.tool_call[0]}\n{call}\n{model.tool_call[1]}" for call, got in asked if not got]
        since.append({
            "role": "assistant",
            "content": "\n".join(filter(None, [said.strip(), *broken])),
            **({"tool_calls": [{"type": "function", "function": {"name": n, "arguments": a}} for n, a in readable]} if readable else {}),
        })
        failed += 1
        for name, arguments in readable:
            output, ok = use(name, arguments, allowed)
            failed = 0 if ok else failed
            yield {"tool": {"name": name, "input": arguments, "output": output, "ok": ok}}
            since.append({"role": "tool", "name": name, "content": output})
        for _ in broken:
            since.append({"role": "tool", "name": allowed[0], "content": "Error: that call wasn't valid JSON. Try again."})
