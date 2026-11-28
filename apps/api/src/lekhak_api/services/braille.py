"""Braille output, identical to packages/contracts/src/braille.ts.

English: uncontracted (grade 1) Unified English Braille. Devanagari: Bharati Braille.
BRF: North American ASCII Braille, 40 cells a line, 25 lines a page.
"""

import re
import unicodedata


def _cell(*dots: int) -> str:
    bits = 0
    for d in dots:
        bits |= 1 << (d - 1)
    return chr(0x2800 + bits)


LETTERS = {
    "a": _cell(1), "b": _cell(1, 2), "c": _cell(1, 4), "d": _cell(1, 4, 5), "e": _cell(1, 5), "f": _cell(1, 2, 4),
    "g": _cell(1, 2, 4, 5), "h": _cell(1, 2, 5), "i": _cell(2, 4), "j": _cell(2, 4, 5), "k": _cell(1, 3),
    "l": _cell(1, 2, 3), "m": _cell(1, 3, 4), "n": _cell(1, 3, 4, 5), "o": _cell(1, 3, 5), "p": _cell(1, 2, 3, 4),
    "q": _cell(1, 2, 3, 4, 5), "r": _cell(1, 2, 3, 5), "s": _cell(2, 3, 4), "t": _cell(2, 3, 4, 5),
    "u": _cell(1, 3, 6), "v": _cell(1, 2, 3, 6), "w": _cell(2, 4, 5, 6), "x": _cell(1, 3, 4, 6),
    "y": _cell(1, 3, 4, 5, 6), "z": _cell(1, 3, 5, 6),
}  # fmt: skip
DIGIT_LETTERS = "jabcdefghi"
CAPITAL = _cell(6)
NUMBER = _cell(3, 4, 5, 6)

PUNCTUATION = {
    ",": _cell(2), ";": _cell(2, 3), ":": _cell(2, 5), ".": _cell(2, 5, 6), "?": _cell(2, 3, 6), "!": _cell(2, 3, 5),
    "'": _cell(3), "’": _cell(3), "-": _cell(3, 6), "“": _cell(5) + _cell(2, 3, 6), "”": _cell(5) + _cell(3, 5, 6),
    '"': _cell(2, 3, 6), "(": _cell(5) + _cell(1, 2, 6), ")": _cell(5) + _cell(3, 4, 5), "/": _cell(4, 5, 6) + _cell(3, 4),
    "%": _cell(4, 6) + _cell(3, 5, 6), "+": _cell(5) + _cell(2, 3, 5), "=": _cell(5) + _cell(2, 3, 5, 6),
    "×": _cell(5) + _cell(2, 3, 6), "।": _cell(2, 5, 6), "॥": _cell(2, 5, 6) + _cell(2, 5, 6),
}  # fmt: skip

DEVANAGARI = {
    "अ": _cell(1), "आ": _cell(3, 4, 5), "इ": _cell(2, 4), "ई": _cell(3, 5), "उ": _cell(1, 3, 6), "ऊ": _cell(1, 2, 5, 6),
    "ऋ": _cell(5) + _cell(1, 2, 3, 5), "ए": _cell(1, 5), "ऐ": _cell(3, 4), "ओ": _cell(1, 3, 5), "औ": _cell(2, 4, 6),
    "ा": _cell(3, 4, 5), "ि": _cell(2, 4), "ी": _cell(3, 5), "ु": _cell(1, 3, 6), "ू": _cell(1, 2, 5, 6),
    "ृ": _cell(5) + _cell(1, 2, 3, 5), "े": _cell(1, 5), "ै": _cell(3, 4), "ो": _cell(1, 3, 5), "ौ": _cell(2, 4, 6),
    "ॉ": _cell(3, 4, 5),
    "क": _cell(1, 3), "ख": _cell(4, 6), "ग": _cell(1, 2, 4, 5), "घ": _cell(1, 2, 6), "ङ": _cell(3, 4, 6),
    "च": _cell(1, 4), "छ": _cell(1, 6), "ज": _cell(2, 4, 5), "झ": _cell(3, 5, 6), "ञ": _cell(2, 5),
    "ट": _cell(2, 3, 4, 5, 6), "ठ": _cell(2, 4, 5, 6), "ड": _cell(1, 2, 4, 6), "ढ": _cell(1, 2, 3, 4, 5, 6),
    "ण": _cell(3, 4, 5, 6), "त": _cell(2, 3, 4, 5), "थ": _cell(1, 4, 5, 6), "द": _cell(1, 4, 5), "ध": _cell(2, 3, 4, 6),
    "न": _cell(1, 3, 4, 5), "प": _cell(1, 2, 3, 4), "फ": _cell(2, 3, 5), "ब": _cell(1, 2), "भ": _cell(4, 5),
    "म": _cell(1, 3, 4), "य": _cell(1, 3, 4, 5, 6), "र": _cell(1, 2, 3, 5), "ल": _cell(1, 2, 3), "व": _cell(1, 2, 3, 6),
    "ळ": _cell(4, 5, 6), "श": _cell(1, 4, 6), "ष": _cell(1, 2, 3, 4, 6), "स": _cell(2, 3, 4), "ह": _cell(1, 2, 5),
    "्": _cell(4), "ं": _cell(5, 6), "ँ": _cell(3), "ः": _cell(6), "़": _cell(4, 6),
}  # fmt: skip

DEVANAGARI_DIGITS = "०१२३४५६७८९"
_WHITESPACE = re.compile(r"\s")


def to_braille(text: str) -> str:
    out: list[str] = []
    in_number = False
    for ch in unicodedata.normalize("NFC", text):
        deva = DEVANAGARI_DIGITS.find(ch)
        digit = deva if deva >= 0 else (int(ch) if "0" <= ch <= "9" else -1)
        if digit >= 0:
            if not in_number:
                out.append(NUMBER)
            out.append(LETTERS[DIGIT_LETTERS[digit]])
            in_number = True
            continue
        if in_number and ch not in ".,":
            in_number = False
        lower = ch.lower()
        if lower in LETTERS:
            out.append((CAPITAL if ch != lower else "") + LETTERS[lower])
        elif ch in DEVANAGARI:
            out.append(DEVANAGARI[ch])
        elif ch in PUNCTUATION:
            out.append(PUNCTUATION[ch])
        elif _WHITESPACE.match(ch):
            out.append("\n" if ch == "\n" else " ")
        else:
            out.append(ch)
    return "".join(out)


ASCII_BRAILLE = " A1B'K2L@CIF/MSP\"E3H9O6R^DJG>NTQ,*5<-U8V.%[$+X!&;:4\\0Z7(_?W]#Y)="


def to_brf(braille: str, cells_per_line: int = 40, lines_per_page: int = 25) -> str:
    lines: list[str] = []
    for paragraph in braille.split("\n"):
        line = ""
        for word in (w for w in paragraph.split(" ") if w):
            if line and len(line) + 1 + len(word) > cells_per_line:
                lines.append(line)
                line = ""
            rest = word
            while len(rest) > cells_per_line:
                lines.append(rest[:cells_per_line])
                rest = rest[cells_per_line:]
            line = f"{line} {rest}" if line else rest
        lines.append(line)

    def ascii_cell(c: str) -> str:
        code = ord(c)
        if 0x2800 <= code < 0x2840:
            return ASCII_BRAILLE[code - 0x2800]
        return " " if c == " " else "?"

    ascii_lines = ["".join(ascii_cell(c) for c in line) for line in lines]
    pages = ["\r\n".join(ascii_lines[i : i + lines_per_page]) for i in range(0, len(ascii_lines), lines_per_page)]
    return "\r\n\f".join(pages)
