"""Lesson mode: a teacher's lesson, split into sections a student can listen to and move between by voice."""

import re

from ..schemas import LessonSection

MAX_SECTIONS = 200
_HEADING = re.compile(r"^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$")


def split_sections(text: str) -> list[LessonSection]:
    """Lines starting with # are headings: each starts a section that runs to the next heading. Without any
    headings, each paragraph (text between blank lines) is its own section. Text before the first heading is a
    section without a heading."""
    lines = text.replace("\r\n", "\n").split("\n")
    if any(_HEADING.match(line) for line in lines):
        sections: list[LessonSection] = []
        heading, body = "", []
        for line in lines:
            m = _HEADING.match(line)
            if m:
                if heading or _join(body):
                    sections.append(LessonSection(heading=heading, text=_join(body)))
                heading, body = m.group(1).strip(), []
            else:
                body.append(line)
        if heading or _join(body):
            sections.append(LessonSection(heading=heading, text=_join(body)))
    else:
        paragraphs = re.split(r"\n\s*\n", text.replace("\r\n", "\n"))
        sections = [LessonSection(heading="", text=_join(p.split("\n"))) for p in paragraphs if p.strip()]
    return sections[:MAX_SECTIONS]


def _join(lines: list[str]) -> str:
    """One paragraph per blank-line block, with each block's lines joined by spaces."""
    blocks = re.split(r"\n\s*\n", "\n".join(lines))
    return "\n\n".join(" ".join(part.strip() for part in block.split("\n") if part.strip()) for block in blocks).strip()


def normalize_code(code: str) -> str:
    """ "l7k 2qx" → "L7K2QX": students may say or type it with spaces or in lower case."""
    return re.sub(r"[\s-]", "", code).upper()
