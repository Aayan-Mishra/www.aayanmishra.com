"""A calculator the models can use: `calculate("17 * 24")` is "408", and `calculate("2x + 3 = 7")` is "x = 2".

What a model writes is never run as code. This has a small parser of its own that knows numbers, + - * / ^ ! %,
brackets, one unknown, and the functions and constants listed below, and nothing else, with limits on how long a sum
may be and how big its numbers may get. Fractions are kept exact all the way through, so 0.1 + 0.2 is 0.3; roots,
logs and trigonometry are worked out to 50 digits.

Anything it can't do raises Unworkable, with a message meant for the model. So does a sum that could mean two
things, such as 200 + 10% or sin(30): a wrong answer it's sure of is worse than being asked again.
"""

from __future__ import annotations

import math
import re
from fractions import Fraction

import mpmath  # comes with torch, through sympy

MAX_LENGTH = 400
MAX_DEPTH = 40
# The highest power of the unknown in an equation
MAX_DEGREE = 6
# About 4,800 digits. Anything bigger is refused before it's worked out.
MAX_BITS = 16_000
# Digits an answer is rounded to when it can't be given exactly
DIGITS = 12

real = mpmath.mp.clone()
real.dps = 50
# A difference smaller than this, next to the numbers it came from, is only the 50th digit's rounding.
TINY = real.mpf(10) ** -40

Number = "Fraction | mpmath.mpf"


class Unworkable(Exception):
    """This can't be worked out. The message is for the model, so it can try again."""


class Percent(Fraction):
    """A number written with a % after it. Any sum done with it gives an ordinary Fraction."""


TOO_BIG = "The numbers get too big to work out."


def tidy(x) -> Number:
    """Checks a result is a sensible size, and makes a rounded one exact again if it's a whole number or a short
    decimal: sin(30 deg) is 0.5."""
    if isinstance(x, Fraction):
        if max(x.numerator.bit_length(), x.denominator.bit_length()) > MAX_BITS:
            raise Unworkable(TOO_BIG)
        return x
    if not isinstance(x, real.mpf) or not real.isfinite(x):
        raise Unworkable("That isn't a real number.")
    if x and abs(real.mag(x)) > MAX_BITS:
        raise Unworkable(TOO_BIG)
    for scale in (1, 10**DIGITS):
        near = real.nint(x * scale)
        if near and abs(x * scale - near) <= TINY * abs(near):
            return Fraction(int(near), scale)
    return x if x else Fraction(0)


class Unknown:
    """Something with the unknown in it: parts[0] + parts[1] x + parts[2] x^2 and so on."""

    def __init__(self, parts: list):
        self.parts = parts

    def __neg__(self):
        return Unknown([-p for p in self.parts])


def with_unknown(a, b, op):
    """`op` on two things, when at least one has the unknown in it."""
    a, b = (x.parts if isinstance(x, Unknown) else [x] for x in (a, b))
    if op is multiply:
        out = [Fraction(0)] * (len(a) + len(b) - 1)
        for i, x in enumerate(a):
            for j, y in enumerate(b):
                out[i + j] = both(out[i + j], both(x, y, multiply), add)
    elif op in (add, subtract):
        size = max(len(a), len(b))
        a, b = (x + [Fraction(0)] * (size - len(x)) for x in (a, b))
        out = [both(x, y, op) for x, y in zip(a, b)]
    elif op is divide and len(b) == 1:
        out = [both(x, b[0], divide) for x in a]
    else:
        raise Unworkable("The unknown can't be there. Multiply both sides out first, so nothing is divided by it.")
    while len(out) > 1 and out[-1] == 0:
        out.pop()
    if len(out) > MAX_DEGREE + 1:
        raise Unworkable(f"It only solves equations up to the power of {MAX_DEGREE}.")
    return Unknown(out) if len(out) > 1 else out[0]


def number(x):
    """x, if it's only a number."""
    if isinstance(x, Unknown):
        raise Unworkable("The unknown can't be inside a function or a power. It only solves equations like 2x^2 + 5x = 1.")
    return Fraction(x) if isinstance(x, Percent) else x


def rough(x) -> mpmath.mpf:
    return real.mpf(x.numerator) / x.denominator if isinstance(x, Fraction) else x


def both(a, b, op):
    """`op` on two numbers: exactly if both are exact."""
    if isinstance(a, Unknown) or isinstance(b, Unknown):
        return with_unknown(a, b, op)
    if isinstance(a, Fraction) and isinstance(b, Fraction):
        return tidy(op(Fraction(a), Fraction(b)))
    a, b = rough(a), rough(b)
    out = op(a, b)
    # two rounded numbers that should cancel out leave only their rounding
    return Fraction(0) if abs(out) <= TINY * max(abs(a), abs(b)) and op in (add, subtract) else tidy(out)


def add(a, b):
    return a + b


def subtract(a, b):
    return a - b


def multiply(a, b):
    return a * b


def divide(a, b):
    if b == 0:
        raise Unworkable("That divides by zero.")
    return a / b


def modulo(a, b):
    if b == 0:
        raise Unworkable("That divides by zero.")
    return a - b * (a // b if isinstance(a, Fraction) else real.floor(a / b))


def exact_root(x: Fraction, n: int) -> Fraction | None:
    """The nth root of x (not negative), if it's a whole number or a fraction."""
    def whole(k: int) -> int | None:
        r = math.isqrt(k) if n == 2 else int(real.nint(real.root(k, n)))
        return r if r**n == k else None

    top, bottom = whole(x.numerator), whole(x.denominator)
    return None if top is None or bottom is None else Fraction(top, bottom)


def power(a, b):
    if isinstance(a, Unknown):
        out = Fraction(1)
        for _ in range(whole(b, 0, MAX_DEGREE, "a power of the unknown")):
            out = both(out, a, multiply)
        return out
    b = number(b)
    if isinstance(b, Fraction) and b.denominator == 1:
        n = int(b)
        if a == 0 and n < 0:
            raise Unworkable("That divides by zero.")
        if isinstance(a, Fraction):
            if a not in (0, 1, -1) and max(a.numerator.bit_length(), a.denominator.bit_length(), 2) * abs(n) > 2 * MAX_BITS:
                raise Unworkable(TOO_BIG)
            return tidy(Fraction(a) ** (n if a not in (0, 1, -1) else n % 2 or (0 if n == 0 else 2)))
    if a < 0:
        raise Unworkable("A negative number to that power isn't a real number.")
    if a == 0:
        return Fraction(0) if b > 0 else Fraction(1)
    if isinstance(a, Fraction) and isinstance(b, Fraction) and b.denominator <= 64:
        root = exact_root(a, b.denominator)
        if root is not None:
            return power(root, Fraction(b.numerator))
    if abs(rough(b) * real.log(rough(a), 2)) > MAX_BITS:
        raise Unworkable(TOO_BIG)
    return tidy(rough(a) ** rough(b))


def root(x, n=Fraction(2)):
    n = whole(n, 1, 64, "the root")
    if x < 0:
        if n % 2 == 0:
            raise Unworkable("The root of a negative number isn't a real number.")
        return -root(-x, Fraction(n))
    return power(x, Fraction(1, n))


def whole(x, low: int, high: int, what: str = "this") -> int:
    if not isinstance(x, Fraction) or x.denominator != 1 or not low <= x <= high:
        raise Unworkable(f"For {what}, use a whole number from {low} to {high}.")
    return int(x)


def factorial(x):
    return Fraction(math.factorial(whole(x, 0, 1000, "a factorial")))


def choose(n, k):
    return Fraction(math.comb(whole(n, 0, 5000, "nCr"), whole(k, 0, 5000, "nCr")))


def arrange(n, k):
    return Fraction(math.perm(whole(n, 0, 1000, "nPr"), whole(k, 0, 1000, "nPr")))


def exact(x) -> Fraction:
    return Fraction(x) if isinstance(x, Fraction) else Fraction(int(real.floor(x * 2**200)), 2**200)


def floor(x):
    return Fraction(math.floor(exact(x)))


def ceil(x):
    return Fraction(math.ceil(exact(x)))


def round_to(x, places=Fraction(0)):
    """Halves round away from zero, as people are taught, not to the nearest even number."""
    scale = Fraction(10) ** whole(places, -30, 30, "decimal places")
    up = Fraction(math.floor(abs(exact(x)) * scale + Fraction(1, 2))) / scale
    return up if x >= 0 else -up


def logarithm(x, base=None):
    if x <= 0 or (base is not None and (base <= 0 or base == 1)):
        raise Unworkable("A logarithm needs a number above 0.")
    top = real.log(rough(x))
    return tidy(top if base is None else top / real.log(rough(base)))


def exponential(x):
    if abs(x) > 11_000:
        raise Unworkable(TOO_BIG)
    return tidy(real.exp(rough(x)))


def circular(name: str):
    def run(x):
        if name in ("sin", "cos", "tan") and isinstance(x, Fraction) and x:
            # An angle with a unit, or with pi in it, isn't a fraction by now. Models often forget to say degrees.
            raise Unworkable(f"Say which unit the angle is in: {name}({write(x).split(' ')[0]} deg) or {name}({write(x).split(' ')[0]} rad).")
        x = rough(x)
        if name in ("asin", "acos") and abs(x) > 1:
            raise Unworkable(f"{name} needs a number from -1 to 1.")
        if name == "tan" and abs(real.cos(x)) < TINY:
            raise Unworkable("tan has no value there.")
        out = getattr(real, name)(x)
        return tidy(out) if abs(out) > TINY else Fraction(0)  # sin(pi)

    return run


def together(op):
    def run(*xs):
        out = xs[0]
        for x in xs[1:]:
            out = op(out, x)
        return out

    return run


def shared(op):
    return lambda a, b: Fraction(op(whole(a, 0, 10**100, "this"), whole(b, 0, 10**100, "this")))


def total(*xs):
    out = Fraction(0)
    for x in xs:
        out = both(out, x, add)
    return out


TEN, TWO = Fraction(10), Fraction(2)
TURN = lambda x: both(x, tidy(real.pi / 180), multiply)  # noqa: E731  degrees to radians

# name: (what it does, fewest inputs, most inputs)
MANY = 100
FUNCTIONS = {
    "sqrt": (root, 1, 1), "cbrt": (lambda x: root(x, Fraction(3)), 1, 1), "root": (root, 2, 2),
    "abs": (abs, 1, 1), "round": (round_to, 1, 2), "floor": (floor, 1, 1), "ceil": (ceil, 1, 1),
    "ln": (logarithm, 1, 1), "log": (lambda x, base=TEN: logarithm(x, base), 1, 2),
    "log10": (lambda x: logarithm(x, TEN), 1, 1), "log2": (lambda x: logarithm(x, TWO), 1, 1),
    "exp": (exponential, 1, 1), "pow": (power, 2, 2), "mod": (lambda a, b: both(a, b, modulo), 2, 2),
    **{n: (circular(n), 1, 1) for n in ("sin", "cos", "tan", "asin", "acos", "atan")},
    "radians": (TURN, 1, 1), "degrees": (lambda x: both(x, tidy(180 / real.pi), multiply), 1, 1),
    "factorial": (factorial, 1, 1), "ncr": (choose, 2, 2), "comb": (choose, 2, 2), "npr": (arrange, 2, 2), "perm": (arrange, 2, 2),
    "gcd": (together(shared(math.gcd)), 1, MANY), "lcm": (together(shared(math.lcm)), 1, MANY),
    "min": (min, 1, MANY), "max": (max, 1, MANY), "sum": (total, 1, MANY),
    "mean": (lambda *xs: both(total(*xs), Fraction(len(xs)), divide), 1, MANY),
}
CONSTANTS = {"pi": +real.pi, "tau": 2 * real.pi, "e": +real.e}

# --- Reading ---------------------------------------------------------------------------------------------------

SAME = str.maketrans({"×": "*", "·": "*", "⋅": "*", "∙": "*", "÷": "/", "∕": "/", "⁄": "/", "−": "-", "–": "-", "—": "-",
                      "[": "(", "]": ")", "$": " ", "€": " ", "£": " ", "\u00a0": " ", "\u202f": " ", "\u2009": " "})
RAISED = str.maketrans("⁰¹²³⁴⁵⁶⁷⁸⁹⁻", "0123456789-")
PLAIN = r"(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?"
GROUPED = r"\d{1,3}(?:,\d{3})+(?![\d,])(?:\.\d+)?"
WORD = r"[A-Za-zπ][A-Za-z0-9_]*"
TOKEN = re.compile(rf"\s*(?:(?P<number>{PLAIN})|(?P<word>{WORD})|(?P<sign>\*\*|//|[-+*/^!%°√(),]))", re.ASCII)
TOKEN_GROUPED = re.compile(rf"\s*(?P<number>{GROUPED})", re.ASCII)
DEGREES = ("°", "deg", "degs", "degree", "degrees")
RADIANS = ("rad", "rads", "radian", "radians")
JOINS = ("of", "mod")  # words that go between two numbers
# In a sum, an x between two numbers is a times sign. In an equation, it's the unknown.
TIMES = re.compile(r"(?<=[\d)!%°])\s*[xX]\s*(?=[-.\d(√π]|e\b|[A-Za-z]{2})")


def clean(text: str) -> str:
    text = re.sub(r"([A-Za-z]\s*\(\s*)[\[({]([^][(){}]*)[\])}](\s*\))", r"\1\2\3", text)  # mean([1, 2, 3])
    text = re.sub(r"[⁰¹²³⁴⁵⁶⁷⁸⁹⁻]+", lambda m: f"^({m[0].translate(RAISED)})", text.translate(SAME))
    return re.sub(r"^\s*=|=\s*\??\s*$", "", text).strip()


def tokens(text: str) -> list[tuple[str, str]]:
    """The sum as (kind, text) pairs. A comma groups thousands, except between a function's inputs."""
    out: list[tuple[str, str]] = []
    inside: list[bool] = []  # for each open bracket, whether it holds a function's inputs
    at = 0
    while at < len(text):
        got = (not any(inside) and TOKEN_GROUPED.match(text, at)) or TOKEN.match(text, at)
        if not got:
            if not text[at:].strip():
                break
            bad = text[at:].strip()[0]
            raise Unworkable(f"It doesn't know what {bad!r} means here.")
        kind, value = got.lastgroup, got[got.lastgroup]
        if value == "(":
            inside.append(bool(out) and out[-1][0] == "word" and out[-1][1].lower() in FUNCTIONS)
        elif value == ")" and inside:
            inside.pop()
        out.append((kind, value))
        at = got.end()
    return out


def strangers(text: str) -> list[str]:
    """The words in it that aren't part of the calculator: unknowns, or letters a formula was left with."""
    known = {*FUNCTIONS, *CONSTANTS, *JOINS, *DEGREES, *RADIANS, "π"}
    words = [value for kind, value in tokens(text) if kind == "word"]
    return list(dict.fromkeys(w for w in words if w.lower() not in known))


class Reader:
    """Reads the sum and works it out as it goes."""

    def __init__(self, text: str):
        self.items = tokens(text)
        self.at = 0
        self.depth = 0

    def peek(self) -> str:
        return self.items[self.at][1] if self.at < len(self.items) else ""

    def take(self, *wanted: str) -> str:
        if self.peek().lower() in wanted and self.peek():
            self.at += 1
            return self.items[self.at - 1][1].lower()
        return ""

    def starts_number(self) -> bool:
        """Whether what's next could be the start of a number: that makes the % before it "remainder"."""
        if self.at >= len(self.items):
            return False
        kind, value = self.items[self.at]
        return kind == "number" or value in ("(", "√") or (kind == "word" and value.lower() not in JOINS)

    def all(self) -> Number:
        if not self.items:
            raise Unworkable("There's no sum to work out.")
        out = self.sum()
        if self.at < len(self.items):
            kind, value = self.items[self.at]
            if value == ",":
                raise Unworkable("Work out one sum at a time.")
            if kind == "number":
                raise Unworkable(f"Something is missing before {value!r}. Write * to multiply.")
            raise Unworkable(f"There's a {value!r} that doesn't belong.")
        return out

    def sum(self) -> Number:
        self.depth += 1
        if self.depth > MAX_DEPTH:
            raise Unworkable("That has too many brackets inside each other.")
        out = self.product()
        while sign := self.take("+", "-"):
            by = self.product()
            if isinstance(by, Percent) and not isinstance(out, Percent) and out != 1:
                # 200 + 10% is 220 to a shopkeeper and 200.1 to a mathematician. 1 + 10% is 1.1 to both.
                raise Unworkable("Adding or taking away a percentage can mean two things. Write 200 * (1 + 10%) or 200 + 0.1.")
            out = both(out, by, add if sign == "+" else subtract)
        self.depth -= 1
        return out

    def product(self) -> Number:
        out = self.signed()
        divided = False
        while True:
            if sign := self.take("*", "/", "//", "%", *JOINS):
                by = self.signed()
                divided = divided or sign in ("/", "//")
                if sign == "//":
                    out = floor(number(both(out, by, divide)))
                else:
                    out = both(out, by, divide if sign == "/" else modulo if sign in ("%", "mod") else multiply)
            elif self.starts_number() and self.items[self.at][0] != "number":  # 2(3 + 4), 2pi or 2x
                if divided:
                    raise Unworkable("Use brackets to show what's divided: 1/(2x) or (1/2)*x.")
                out = both(out, self.raised(), multiply)
            else:
                return out

    def signed(self) -> Number:
        minus = False
        while sign := self.take("-", "+"):
            minus ^= sign == "-"
        out = self.raised()
        return (Percent(-out) if isinstance(out, Percent) else -out) if minus else out

    def raised(self) -> Number:
        out = self.after()
        if not self.take("^", "**"):
            return out
        self.depth += 1
        if self.depth > MAX_DEPTH:
            raise Unworkable("That has too many powers inside each other.")
        out = power(out, self.signed())  # right to left: 2^3^2 is 2^9
        self.depth -= 1
        return out

    def after(self) -> Number:
        """A number with any !, % or ° after it."""
        out = self.one()
        while True:
            if self.take("!"):
                out = factorial(number(out))
            elif self.take(*DEGREES):
                out = TURN(number(out))
            elif self.peek().lower() in RADIANS:
                self.at += 1
                out = rough(number(out))
            elif self.peek() == "%":
                self.at += 1
                if self.starts_number():
                    self.at -= 1
                    return out
                out = both(out, Fraction(100), divide)
                out = Percent(out) if isinstance(out, Fraction) else out
            else:
                return out

    def one(self) -> Number:
        if self.at >= len(self.items):
            raise Unworkable("The sum ends too soon.")
        kind, value = self.items[self.at]
        self.at += 1
        if kind == "number":
            size = re.search(r"[eE]([+-]?\d+)$", value)
            if size and (len(size[1]) > 5 or abs(int(size[1])) > 4000):
                raise Unworkable(TOO_BIG)
            return tidy(Fraction(value.replace(",", "")))
        if value == "√":
            self.depth += 1
            if self.depth > MAX_DEPTH:
                raise Unworkable("That has too many roots inside each other.")
            out = root(number(self.one()))
            self.depth -= 1
            return out
        if value == "(":
            out = self.sum()
            self.close()
            return Fraction(out) if isinstance(out, Percent) else out
        if kind == "word":
            name = "pi" if value == "π" else value.lower()
            if name in FUNCTIONS:
                return self.function(name)
            if name in CONSTANTS:
                return CONSTANTS[name]
            if len(value) == 1:
                return Unknown([Fraction(0), Fraction(1)])
            raise Unworkable(f"It doesn't know {value[:30]!r}. Leave out words and units.")
        raise Unworkable(f"A number is missing before {value!r}.")

    def close(self) -> None:
        # a bracket left open at the very end is forgiven
        if not self.take(")") and self.at < len(self.items):
            raise Unworkable(f"A bracket is missing before {self.peek()!r}.")

    def function(self, name: str) -> Number:
        run, fewest, most = FUNCTIONS[name]
        if not self.take("("):
            raise Unworkable(f"Put brackets after {name}, like {name}({', '.join('2' * fewest)}).")
        inputs = [self.sum()]
        while self.take(","):
            inputs.append(self.sum())
        self.close()
        if not fewest <= len(inputs) <= most:
            raise Unworkable(f"{name} takes {fewest if fewest == most else f'{fewest} to {most}'} number{'s' if most > 1 else ''}, not {len(inputs)}.")
        return run(*(number(x) for x in inputs))


# --- Equations -------------------------------------------------------------------------------------------------

def solutions(parts: list) -> list:
    """Where parts[0] + parts[1] x + parts[2] x^2 and so on is 0, smallest first. Real ones only."""
    if len(parts) == 2:
        return [both(-parts[0], parts[1], divide)]
    if len(parts) == 3:
        c, b, a = parts
        inside = both(both(b, b, multiply), both(Fraction(4), both(a, c, multiply), multiply), subtract)
        if inside < 0:
            return []
        way = root(inside)
        found = [both(both(-b, w, add), both(TWO, a, multiply), divide) for w in ((way, -way) if way else (way,))]
        return sorted(found, key=rough)
    out: list = []
    for z in real.polyroots([rough(p) for p in reversed(parts)], maxsteps=200, extraprec=300):
        x = real.re(z)
        if abs(real.im(z)) > real.mpf(10) ** -15 * max(1, abs(x)) or any(abs(x - rough(o)) < real.mpf(10) ** -15 * max(1, abs(x)) for o in out):
            continue
        # a whole number or short decimal, if that's exactly right
        near = round_to(x, Fraction(DIGITS))
        value = Fraction(0)
        for p in reversed(parts):
            value = both(both(value, near, multiply), p, add)
        out.append(near if value == 0 else x)
    return sorted(out, key=rough)


def solve(text: str) -> str:
    left, *right = text.split("=")
    if len(right) != 1:
        raise Unworkable("Send one equation, with one = in it.")
    names = strangers(f"{left} + {right[0]}")
    if not names:
        raise Unworkable("There's no unknown in that equation. Send only the sum, without the =.")
    if len(names) > 1:
        raise Unworkable(f"It solves for one unknown, and that has {len(names)}: {', '.join(names)[:80]}. Put numbers in place of the others.")
    if len(names[0]) > 1:
        raise Unworkable(f"Use one letter for the unknown, not {names[0][:30]!r}.")
    name, rest = names[0], both(*(Reader(side).all() for side in (left, right[0])), subtract)
    if not isinstance(rest, Unknown):
        return f"True for any {name}" if rest == 0 else "No solutions"
    found = []
    for x in solutions(rest.parts):
        value = write(x)
        # "x ≈ 0.333333333333 (exactly 1/3)" reads better than "x = 0.333333333333 (rounded, exactly 1/3)"
        found.append(f"{name} ≈ {value}".replace("(rounded, ", "(").replace(" (rounded)", "") if "(rounded" in value else f"{name} = {value}")
    return " or ".join(found) or "No real solutions"


# --- Writing ---------------------------------------------------------------------------------------------------

def decimal(x: Fraction, places: int) -> str:
    """x rounded to so many decimal places, without zeros at the end."""
    n = math.floor(abs(x) * 10**places + Fraction(1, 2))
    digits = str(n).rjust(places + 1, "0")
    text = f"{digits[:-places]}.{digits[-places:]}".rstrip("0").rstrip(".") if places else digits
    return f"-{text}" if x < 0 and n else text


def write(x: Number) -> str:
    """The answer, exactly if that's a reasonable length, or else rounded, and said to be."""
    if isinstance(x, Fraction):
        x = Fraction(x)
        left, twos, fives = x.denominator, 0, 0
        while left % 2 == 0:
            left, twos = left // 2, twos + 1
        while left % 5 == 0:
            left, fives = left // 5, fives + 1
        places = max(twos, fives)
        if left == 1 and places <= DIGITS and abs(x) < 10**40:
            return decimal(x, places)
        fraction = f", exactly {x}" if left != 1 and x.denominator <= 10_000 and abs(x.numerator) < 10**9 else ""
    else:
        fraction = ""
        x = exact(x) if abs(x) > 1 else Fraction(int(real.nint(x * 2**400)), 2**400) if real.mag(x) > -200 else x
    if not isinstance(x, Fraction):
        size = int(real.floor(real.log10(abs(x))))
        scaled = exact(x / real.mpf(10) ** size)
    else:
        size = len(str(abs(x.numerator) // x.denominator)) - 1 if abs(x) >= 1 else -len(str(x.denominator // abs(x.numerator)))
        if abs(x) < 1 and abs(x) * Fraction(10) ** -(size + 1) >= 1:
            size += 1
        if -7 < size < 20:
            text = decimal(x, max(2, DIGITS - 1 - size))
            return text if Fraction(text) == x else f"{text} (rounded{fraction})"
        scaled = x / Fraction(10) ** size
    text = decimal(scaled, DIGITS - 1)
    if text.lstrip("-").startswith("10"):
        text, size = text.replace("10", "1", 1), size + 1
    text = f"{text}e{size}"
    return text if isinstance(x, Fraction) and Fraction(text) == x else f"{text} (rounded{fraction})"


def calculate(text: str) -> str:
    if len(text) > MAX_LENGTH:
        raise Unworkable(f"Keep a sum under {MAX_LENGTH} characters.")
    text = clean(text)
    if asked := re.fullmatch(r"solve\s*\((.*?)(?:,\s*[A-Za-z]\s*)?\)", text, re.S | re.I):
        text = asked[1] if "=" in asked[1] else f"{asked[1]} = 0"
    try:
        if "=" in text:
            return solve(text)
        text = TIMES.sub(" * ", text)
        if names := strangers(text):
            raise Unworkable(f"It doesn't know what {', '.join(names)[:80]} stands for. Put the numbers in, or send a whole "
                             "equation with one unknown, like 2x + 3 = 7.")
        return write(number(Reader(text).all()))
    except (ValueError, OverflowError, ZeroDivisionError, ArithmeticError, mpmath.libmp.NoConvergence):
        raise Unworkable("That can't be worked out.") from None
