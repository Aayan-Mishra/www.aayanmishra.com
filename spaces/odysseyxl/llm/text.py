"""Sorts a model's raw output, as it streams, into its thinking and its answer."""

from __future__ import annotations

REASONING, TEXT = "reasoning", "text"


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
                keep = self._held(marks)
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

    def _held(self, marks: list[str]) -> int:
        """How much of the end of the buffer could still turn into a mark."""
        longest = max((len(m) for m in marks), default=1) - 1
        for n in range(min(longest, len(self.buf)), 0, -1):
            if any(m.startswith(self.buf[-n:]) for m in marks if len(m) > n):
                return n
        return 0

    def _emit(self, out: list[tuple[str, str]], text: str) -> None:
        if self.fresh:
            text = text.lstrip()  # the blank lines around the markers
        if text:
            self.fresh = False
            if self.state == TEXT:
                self.may_open = False
            out.append((self.state, text))
