"""Sorts a model's raw output, as it streams, into its thinking and its answer."""

from __future__ import annotations

import re

REASONING, TEXT = "reasoning", "text"


def held(text: str, marks: list[str]) -> int:
    """How much of the end of the text could still turn into one of the marks."""
    longest = max((len(m) for m in marks), default=1) - 1
    for n in range(min(longest, len(text)), 0, -1):
        if any(m.startswith(text[-n:]) for m in marks if len(m) > n):
            return n
    return 0


# A number that isn't a label: the 12 in "Step 1 is 12", but not the 1
AMOUNT = re.compile(r"(?<![a-z\d.])(?<!step )(?<!part )(?<!case )(?<!question )(?<!problem )(?<!example )(?<!method )(?<!option )"
                    r"\d[\d.,]*", re.I)


def without_drafts(parts: list[str]) -> list[str]:
    """What a model wrote between using tools, leaving out what it then wrote again. Some write their whole answer
    with guessed numbers, work the numbers out, and write it all once more with the right ones."""
    def sentences(text: str) -> list[str]:
        text = re.sub(r"^\s*(\d+)[.)]\s+", r"item\1 ", text, flags=re.M)  # in a list, the number is a label too
        found = re.split(r"(?<=[.!?:])\s+|\n+", text)
        return [AMOUNT.sub("#", s).strip(" .").lower() for s in found if s.strip()]

    def again(part: str, later: str) -> bool:
        mine, theirs = sentences(part), set(sentences(later))
        return bool(mine) and sum(s in theirs for s in mine) >= 0.6 * len(mine)

    return [p for i, p in enumerate(parts) if p.strip() and not any(again(p, later) for later in parts[i + 1:])]


class Splitter:
    """Feed it the output piece by piece; it gives back ("reasoning" | "text", piece) pairs.

    A marker or stop string can arrive in several pieces, so anything that might be the start of one is held
    back until it's clear. Thinking only counts at the start of a reply: a model that later writes about
    "<think>" is just writing about it. Stop strings are only looked for in the answer.
    """

    def __init__(self, markers: tuple[str, str] | None = None, stops: list[str] | None = None, thinking: bool = False):
        self.open, self.close = markers or ("", "")
        self.stops = [s for s in (stops or []) if s]
        # `thinking`: the model's own template already opened the thinking, so its output starts inside it
        self.state = REASONING if markers and thinking else TEXT
        self.may_open = bool(markers) and not thinking
        self.fresh = True  # nothing but spaces written in this part yet
        self.stopped = False
        self.buf = ""

    def feed(self, piece: str) -> list[tuple[str, str]]:
        if self.stopped:
            return []
        self.buf += piece
        out: list[tuple[str, str]] = []
        while True:
            marks = self._marks()
            hits = [(at, -len(m), m) for m in marks if (at := self.buf.find(m)) >= 0]
            if not hits:
                keep = held(self.buf, marks)
                self._emit(out, self.buf[: len(self.buf) - keep])
                self.buf = self.buf[len(self.buf) - keep:]
                return out
            at, _, mark = min(hits)
            if self.state == TEXT and mark == self.open and self.may_open and (self.buf[:at].strip() or not self.fresh):
                # thinking has to come first, so this is only text
                self.may_open = False
                continue
            self._emit(out, self.buf[:at])
            self.buf = self.buf[at + len(mark):]
            if self.state == REASONING:
                self.state, self.fresh = TEXT, True
            elif mark == self.open and self.may_open:
                self.state, self.fresh, self.may_open = REASONING, True, False
            else:
                self.stopped, self.buf = True, ""
                return out

    def finish(self) -> list[tuple[str, str]]:
        """What was still held back when the output ended."""
        out: list[tuple[str, str]] = []
        if not self.stopped:
            self._emit(out, self.buf)
        self.buf = ""
        return out

    def _marks(self) -> list[str]:
        if self.state == REASONING:
            return [self.close]
        return [*([self.open] if self.may_open else []), *self.stops]

    def _emit(self, out: list[tuple[str, str]], text: str) -> None:
        if self.fresh:
            text = text.lstrip()  # the blank lines around the markers
        if text:
            self.fresh = False
            if self.state == TEXT:
                self.may_open = False
            out.append((self.state, text))
