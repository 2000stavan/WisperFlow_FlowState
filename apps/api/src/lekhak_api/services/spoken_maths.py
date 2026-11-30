"""Spoken maths inside a dictated sentence, written with symbols.

"the formula is v is equal to u plus a t" -> "the formula is v = u + at"
"speed is equal to distance divided by time" -> "speed = distance/time"
"a squared plus b squared equals c squared" -> "a² + b² = c²"

Applied to the server's own transcript of a dictation clip (so the witnessed text and the transcript agree), in
English, when the exam allows spoken formulas (strict mode or not). Only spans that are clearly an equation change:
<expression> <relation> <expression>, where the relation is "is equal to", "equals", "is greater than"…, and either
side has an operation ("plus", "minus", "times", "divided by", "upon", "squared", "to the power of"), or every term
is a letter or a number ("x equals 2"). Prose with "equal" in it ("his height is equal to mine") stays prose.
"""

import re

RELATIONS = [
    (("is", "not", "equal", "to"), "≠"),
    (("is", "greater", "than", "or", "equal", "to"), "≥"),
    (("is", "less", "than", "or", "equal", "to"), "≤"),
    (("greater", "than", "or", "equal", "to"), "≥"),
    (("less", "than", "or", "equal", "to"), "≤"),
    (("is", "equal", "to"), "="),
    (("is", "equals", "to"), "="),
    (("is", "equals"), "="),
    (("equals", "to"), "="),
    (("equal", "to"), "="),
    (("equals",), "="),
    (("is", "greater", "than"), ">"),
    (("is", "less", "than"), "<"),
    (("greater", "than"), ">"),
    (("less", "than"), "<"),
]
BINARY = [
    (("multiplied", "by"), " × "),
    (("divided", "by"), "/"),
    (("plus",), " + "),
    (("minus",), " - "),
    (("times",), " × "),
    (("into",), " × "),
    (("upon",), "/"),
    (("over",), "/"),
]
POWER = [(("to", "the", "power", "of"), "^"), (("to", "the", "power"), "^"), (("raised", "to"), "^")]
POSTFIX = {"squared": "²", "cubed": "³"}
NUMBERS = {
    "zero": "0", "one": "1", "two": "2", "three": "3", "four": "4", "five": "5", "six": "6", "seven": "7",
    "eight": "8", "nine": "9", "ten": "10", "eleven": "11", "twelve": "12", "twenty": "20", "hundred": "100",
    "half": "1/2",
}  # fmt: skip
# Joining words of prose: never a term of an equation (single letters like "a" are allowed as variables).
STOP = frozenset(
    "and or but so because which that where when then the an of in on at for with by is are was were it this "
    "these those as if than also be been has have had not no its their his her our your my what".split()
)
# Two-letter English words that are never a product of two variables, even right after "plus" or "times".
NEVER_VARIABLES = frozenset("is to of or an as if be by in on no so it we he me my up do go us am".split())
SIMPLE = re.compile(r"\d+(?:\.\d+)?[a-z]?|[a-z]\d*")
TRAILING = re.compile(r"[.,;:!?]+$")


def _norm(token: str) -> str:
    return re.sub(r"[^\w]", "", token.lower())


def _match(norms: list[str], i: int, phrases) -> tuple[int, str] | None:
    for phrase, symbol in phrases:
        if tuple(norms[i : i + len(phrase)]) == phrase:
            return len(phrase), symbol
    return None


def _term(raw: str, norm: str, after_operator: bool = False) -> str | None:
    """A letter, a number, a number word, or a quantity word (speed, distance); as written, without punctuation.
    Right after an operator, a two-letter word is two letters multiplied: speech recognition hears "a t" in
    "u plus a t" as the word "at" (seen live: "v is equal to u plus at" stayed as words)."""
    if after_operator and len(norm) == 2 and norm.isalpha() and norm not in NEVER_VARIABLES:
        return re.sub(r"[^\w]", "", raw)
    if not norm or (norm in STOP and len(norm) > 1):
        return None
    if norm in NUMBERS:
        return NUMBERS[norm]
    if SIMPLE.fullmatch(norm) or re.fullmatch(r"[a-z]+", norm):
        return re.sub(r"[^\w]", "", raw)
    return None


class _Expr:
    def __init__(self) -> None:
        self.text = ""
        self.has_op = False
        self.all_simple = True
        self.end = 0
        self.punct = ""


def _expression(raws: list[str], norms: list[str], k: int) -> _Expr | None:
    """term ((op term) | squared | to the power of n | juxtaposed letter)* starting at k; stops at a full stop."""
    first = _term(raws[k], norms[k]) if k < len(raws) else None
    if first is None:
        return None
    e = _Expr()
    e.text = first
    e.all_simple = bool(SIMPLE.fullmatch(norms[k]) or norms[k] in NUMBERS)
    last_simple = e.all_simple
    k += 1
    if TRAILING.search(raws[k - 1]):
        e.end, e.punct = k, TRAILING.search(raws[k - 1]).group(0)
        return e
    while k < len(raws):
        norm = norms[k]
        step = None
        if norm in POSTFIX:
            e.text += POSTFIX[norm]
            step = 1
        elif (power := _match(norms, k, POWER)) and k + power[0] < len(raws):
            exponent = _term(raws[k + power[0]], norms[k + power[0]])
            if exponent is not None:
                e.text += "^" + exponent
                step = power[0] + 1
        elif (op := _match(norms, k, BINARY)) and k + op[0] < len(raws):
            nxt = _term(raws[k + op[0]], norms[k + op[0]], after_operator=True)
            if nxt is not None:
                e.text += op[1] + nxt
                simple = bool(SIMPLE.fullmatch(norms[k + op[0]]) or norms[k + op[0]] in NUMBERS)
                e.all_simple &= simple
                last_simple = simple
                step = op[0] + 1
        elif last_simple and len(norm) == 1 and SIMPLE.fullmatch(norm):
            e.text += re.sub(r"[^\w]", "", raws[k])  # "a t" -> "at", "2 x" -> "2x"
            step = 1
        if step is None:
            break
        e.has_op = True
        k += step
        if m := TRAILING.search(raws[k - 1]):
            e.punct = m.group(0)
            break
    e.end = k
    return e


def to_symbols(text: str) -> str:
    """The sentence with each spoken equation written in symbols; everything else unchanged."""
    raws = text.split()
    norms = [_norm(t) for t in raws]
    out: list[str] = []
    i = 0
    while i < len(raws):
        left = _expression(raws, norms, i)
        if left and not left.punct and left.end < len(raws):
            rel = _match(norms, left.end, RELATIONS)
            right = _expression(raws, norms, left.end + rel[0]) if rel else None
            if rel and right and (left.has_op or right.has_op or (left.all_simple and right.all_simple)):
                out.append(f"{left.text} {rel[1]} {right.text}{right.punct}")
                i = right.end
                continue
        out.append(raws[i])
        i += 1
    return " ".join(out)


def applies(language: str, allow_formulas: bool, strict: bool = False) -> bool:
    """English dictation in an exam that allows spoken formulas. Strict mode doesn't turn it off (seen live: a maths
    exam in strict mode wrote "v is equal to u plus a t" in words); language papers turn formulas off instead (the
    Language paper preset does). `strict` is kept for callers and ignored."""
    return allow_formulas and language.lower().startswith("en")
