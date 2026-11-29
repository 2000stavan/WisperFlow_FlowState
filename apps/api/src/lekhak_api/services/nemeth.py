"""LaTeX → Nemeth Code braille, for formulas in the BRF export (survey S7).

Covers what students dictate in school maths and science, the same subset as the spoken read-back
(apps/web/src/exam/latex-speech.ts): numbers, letters, operators and comparison signs, fractions, powers and
subscripts, roots, brackets, Greek letters, functions, degrees and arrows. In a UEB text, each formula sits
between the Nemeth opening and closing indicators (the "Nemeth within UEB" convention).

Symbols follow the Nemeth Code (1972 revision) tables. This is the basic code without every spacing and
level rule; a braille transcriber should check real exam sheets. Anything outside the subset returns None and
the formula is written in UEB as its LaTeX source, so nothing is lost.
"""

import re


def _cell(*dots: int) -> str:
    bits = 0
    for d in dots:
        bits |= 1 << (d - 1)
    return chr(0x2800 + bits)


OPEN_NEMETH = _cell(4, 5, 6) + _cell(1, 4, 6)
CLOSE_NEMETH = _cell(4, 5, 6) + _cell(1, 5, 6)
NUMERIC = _cell(3, 4, 5, 6)
DIGITS = [_cell(3, 5, 6), _cell(2), _cell(2, 3), _cell(2, 5), _cell(2, 5, 6), _cell(2, 6), _cell(2, 3, 5),
          _cell(2, 3, 5, 6), _cell(2, 3, 6), _cell(3, 5)]  # 0-9, lower cells  # fmt: skip
DECIMAL = _cell(4, 6)
CAPITAL = _cell(6)
LETTERS = {
    "a": _cell(1), "b": _cell(1, 2), "c": _cell(1, 4), "d": _cell(1, 4, 5), "e": _cell(1, 5), "f": _cell(1, 2, 4),
    "g": _cell(1, 2, 4, 5), "h": _cell(1, 2, 5), "i": _cell(2, 4), "j": _cell(2, 4, 5), "k": _cell(1, 3),
    "l": _cell(1, 2, 3), "m": _cell(1, 3, 4), "n": _cell(1, 3, 4, 5), "o": _cell(1, 3, 5), "p": _cell(1, 2, 3, 4),
    "q": _cell(1, 2, 3, 4, 5), "r": _cell(1, 2, 3, 5), "s": _cell(2, 3, 4), "t": _cell(2, 3, 4, 5),
    "u": _cell(1, 3, 6), "v": _cell(1, 2, 3, 6), "w": _cell(2, 4, 5, 6), "x": _cell(1, 3, 4, 6),
    "y": _cell(1, 3, 4, 5, 6), "z": _cell(1, 3, 5, 6),
}  # fmt: skip
GREEK_PREFIX = _cell(4, 6)
GREEK = {
    "alpha": "a", "beta": "b", "gamma": "g", "delta": "d", "epsilon": "e", "theta": _cell(1, 4, 5, 6), "lambda": "l",
    "mu": "m", "pi": "p", "rho": "r", "sigma": "s", "tau": "t", "phi": "f", "omega": "w",
}  # fmt: skip
SPACE = " "
SIGNS = {
    "+": _cell(3, 4, 6), "-": _cell(3, 6), "−": _cell(3, 6), "*": _cell(1, 6), "/": _cell(3, 4),
    "(": _cell(1, 2, 3, 5, 6), ")": _cell(2, 3, 4, 5, 6), "[": _cell(4) + _cell(1, 2, 3, 5, 6),
    "]": _cell(4) + _cell(2, 3, 4, 5, 6), ",": _cell(6), "!": _cell(2, 3, 5), "'": _cell(3, 5, 6),
    "|": _cell(1, 2, 5, 6),
}  # fmt: skip
#: Comparison signs are spaced on both sides in Nemeth.
COMPARISONS = {
    "=": _cell(4, 6) + _cell(1, 3), "<": _cell(5) + _cell(1, 3), ">": _cell(4, 6) + _cell(2),
}  # fmt: skip
COMMANDS = {
    "times": _cell(4) + _cell(1, 6), "cdot": _cell(1, 6), "div": _cell(4, 6) + _cell(3, 4), "pm": _cell(3, 4, 6) + _cell(3, 6),
    "infty": _cell(6) + _cell(1, 2, 3, 4, 5, 6), "circ": _cell(4, 6) + _cell(1, 6), "degree": _cell(4, 6) + _cell(1, 6),
    "rightarrow": _cell(1, 2, 4, 6) + _cell(2, 5) + _cell(2, 5) + _cell(1, 3, 5), "to": _cell(1, 2, 4, 6) + _cell(2, 5) + _cell(2, 5) + _cell(1, 3, 5),
    "angle": _cell(1, 2, 4, 6) + _cell(2, 4, 6), "triangle": _cell(1, 2, 4, 6) + _cell(2, 3, 5),
}  # fmt: skip
COMPARISON_COMMANDS = {
    "le": _cell(5) + _cell(1, 3) + _cell(1, 5, 6) + _cell(4, 6) + _cell(1, 3),
    "leq": _cell(5) + _cell(1, 3) + _cell(1, 5, 6) + _cell(4, 6) + _cell(1, 3),
    "ge": _cell(4, 6) + _cell(2) + _cell(1, 5, 6) + _cell(4, 6) + _cell(1, 3),
    "geq": _cell(4, 6) + _cell(2) + _cell(1, 5, 6) + _cell(4, 6) + _cell(1, 3),
    "neq": _cell(4, 6) + _cell(1, 3) + _cell(4) + _cell(3, 4), "ne": _cell(4, 6) + _cell(1, 3) + _cell(4) + _cell(3, 4),
    "approx": _cell(4) + _cell(3, 5) + _cell(4) + _cell(3, 5),
}  # fmt: skip
FUNCTIONS = {"sin", "cos", "tan", "log", "ln", "exp", "lim", "max", "min"}
IGNORED = {"left", "right", "displaystyle", ",", ";", ":", " ", "quad", "qquad", "mathrm", "mathbf", "mathit"}
FRACTION_OPEN, FRACTION_LINE, FRACTION_CLOSE = _cell(1, 4, 5, 6), _cell(3, 4), _cell(3, 4, 5, 6)
SUPERSCRIPT, SUBSCRIPT, BASELINE = _cell(4, 5), _cell(5, 6), _cell(5)
RADICAL, TERMINATION = _cell(3, 4, 5), _cell(1, 2, 4, 5, 6)

_TOKEN = re.compile(r"\\([A-Za-z]+|.)|(\d+(?:\.\d+)?)|(\S)")


class _Unsupported(Exception):
    pass


def _tokens(latex: str) -> list[str]:
    out: list[str] = []
    for m in _TOKEN.finditer(latex.strip().strip("$")):
        if m.group(1) is not None:
            out.append("\\" + m.group(1))
        else:
            out.append(m.group(2) or m.group(3))
    return out


class _Writer:
    def __init__(self, tokens: list[str]) -> None:
        self.t = tokens
        self.i = 0

    #: What came before a group nested in a fraction, level or root: not a space, so no numeric indicator.
    INSIDE = "\x00"

    def group(self, closing: str | None = None, nested: bool = False) -> str:
        out = ""
        while self.i < len(self.t):
            tok = self.t[self.i]
            if closing and tok == closing:
                self.i += 1
                return out
            out += self.item(out or (self.INSIDE if nested else ""))
        if closing:
            raise _Unsupported("unclosed group")
        return out

    def argument(self) -> str:
        """A {group} or one token, inside a fraction, level or root: numbers there take no numeric indicator."""
        if self.i >= len(self.t):
            raise _Unsupported("missing argument")
        if self.t[self.i] == "{":
            self.i += 1
            return self.group("}", nested=True)
        tok = self.t[self.i]
        if re.fullmatch(r"\d{2,}", tok):  # \frac12: one digit is the argument
            self.t[self.i : self.i + 1] = [tok[0], tok[1:]]
        return self.item(self.INSIDE)

    def number(self, text: str, before: str) -> str:
        cells = "".join(DECIMAL if ch == "." else DIGITS[int(ch)] for ch in text)
        return (NUMERIC if before == "" or before.endswith(SPACE) else "") + cells

    def level(self, indicator: str, body: str) -> str:
        nxt = self.t[self.i] if self.i < len(self.t) else None
        back = (
            ""
            if nxt is None or nxt in ("}",) or nxt in COMPARISONS or nxt.lstrip("\\") in COMPARISON_COMMANDS
            else BASELINE
        )
        return indicator + body + back

    def item(self, before: str) -> str:
        tok = self.t[self.i]
        self.i += 1
        if tok == "{":
            return self.group("}")
        if re.fullmatch(r"\d+(?:\.\d+)?", tok):
            return self.number(tok, before)
        if re.fullmatch(r"[A-Za-z]", tok):
            return (CAPITAL if tok.isupper() else "") + LETTERS[tok.lower()]
        if tok == "^":
            body = self.argument()
            return self.level(SUPERSCRIPT, body)
        if tok == "_":
            body = self.argument()
            return self.level(SUBSCRIPT, body)
        if tok in COMPARISONS:
            return SPACE + COMPARISONS[tok] + SPACE
        if tok in SIGNS:
            return SIGNS[tok]
        if tok.startswith("\\"):
            name = tok[1:]
            if name in IGNORED:
                return ""
            if name in ("frac", "dfrac", "tfrac"):
                top, bottom = self.argument(), self.argument()
                return FRACTION_OPEN + top + FRACTION_LINE + bottom + FRACTION_CLOSE
            if name == "sqrt":
                return RADICAL + self.argument() + TERMINATION
            if name in GREEK:
                g = GREEK[name]
                return GREEK_PREFIX + (LETTERS[g] if len(g) == 1 and g in LETTERS else g)
            if name in COMPARISON_COMMANDS:
                return SPACE + COMPARISON_COMMANDS[name] + SPACE
            if name in COMMANDS:
                return COMMANDS[name]
            if name in FUNCTIONS:
                return "".join(LETTERS[c] for c in name) + SPACE
            if name in ("text", "mbox"):
                body = self.t[self.i]
                if body != "{":
                    raise _Unsupported("text")
                self.i += 1
                words = []
                while self.i < len(self.t) and self.t[self.i] != "}":
                    words.append(self.t[self.i])
                    self.i += 1
                self.i += 1
                return SPACE + "".join(LETTERS.get(c.lower(), "") for c in "".join(words)) + SPACE
        raise _Unsupported(tok)


def to_nemeth(latex: str) -> str | None:
    """Nemeth braille cells for a formula, between the opening and closing Nemeth indicators; None if a part
    of it isn't covered (the caller then writes the LaTeX source)."""
    try:
        body = _Writer(_tokens(latex)).group()
    except (_Unsupported, KeyError, IndexError):
        return None
    body = re.sub(" +", " ", body).strip()
    return f"{OPEN_NEMETH} {body} {CLOSE_NEMETH}" if body else None
