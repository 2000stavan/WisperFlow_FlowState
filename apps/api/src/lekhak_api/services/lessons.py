"""Lesson mode: a teacher's lesson, split into sections a student can listen to and move between by voice."""

import asyncio
import json
import re
from pathlib import Path

from ..schemas import LessonSection
from .files import read_bytes, write_once
from .hashing import sha256_hex

MAX_SECTIONS = 200
#: Without headings, short paragraphs are grouped until a section has about this many characters.
SECTION_TARGET = 500
_HEADING = re.compile(r"^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$")
#: "1. Weak Successors", "2.1 Wars", "IV) Invasions", "B. Trade": a numbered line, short, not ending like a sentence.
_NUMBERED = re.compile(r"^\s*(?:\d{1,2}(?:\.\d{1,2})*\.?|[IVXivx]{1,4}[.)]|[A-Ha-h][.)])\s+\S.{0,88}$")
_SENTENCE_END = (".", "?", "!", "।", ",", ";", ":")


def split_sections(text: str) -> list[LessonSection]:
    """Sections a student moves between by voice.

    - Lines starting with # are headings: each starts a section that runs to the next heading.
    - Otherwise numbered heading lines ("1. Weak Successors"), when there are at least two, do the same; a short
      first line without a full stop is the title of the opening section. (Seen live: a lesson pasted from a
      document, one line per paragraph and no #, became 42 sections of one line each.)
    - Otherwise short paragraphs are grouped into sections of about SECTION_TARGET characters.
    """
    text = text.replace("\r\n", "\n")
    lines = text.split("\n")
    if any(_HEADING.match(line) for line in lines):
        sections = _by_headings(lines, lambda line: (m := _HEADING.match(line)) and m.group(1).strip() or None)
    elif sum(1 for line in lines if _numbered(line)) >= 2:
        sections = _by_headings(lines, _numbered, title=True)
    else:
        sections = _by_size(text)
    return sections[:MAX_SECTIONS]


def _numbered(line: str) -> str | None:
    return line.strip() if _NUMBERED.match(line) and not line.rstrip().endswith(_SENTENCE_END) else None


def _by_headings(lines: list[str], heading_of, title: bool = False) -> list[LessonSection]:
    sections: list[LessonSection] = []
    heading, body = "", []
    first = next((i for i, line in enumerate(lines) if line.strip()), None)
    for i, line in enumerate(lines):
        h = heading_of(line)
        if (
            h is None
            and title
            and i == first
            and len(line.strip()) <= 100
            and not line.rstrip().endswith(_SENTENCE_END)
        ):
            h = line.strip()  # the lesson's title line opens the first section
        if h is None:
            body.append(line)
            continue
        if heading and not _join(body):
            heading = f"{heading}: {h}"  # a heading straight after a heading ("1. Causes", "1. Weak rulers")
            continue
        if heading or _join(body):
            sections.append(LessonSection(heading=heading, text=_join(body)))
        heading, body = h, []
    if heading or _join(body):
        sections.append(LessonSection(heading=heading, text=_join(body)))
    return sections


def _by_size(text: str) -> list[LessonSection]:
    paragraphs = [_join(p.split("\n")) for p in re.split(r"\n\s*\n", text) if p.strip()]
    groups: list[list[str]] = []
    current: list[str] = []
    for p in paragraphs:
        current.append(p)
        if len("\n\n".join(current)) >= SECTION_TARGET:
            groups.append(current)
            current = []
    if current:
        if groups and len("\n\n".join(current)) < SECTION_TARGET // 3:
            groups[-1].extend(current)  # a short tail joins the section before it
        else:
            groups.append(current)
    return [LessonSection(heading="", text="\n\n".join(g)) for g in groups]


def _join(lines: list[str]) -> str:
    """One paragraph per blank-line block, with each block's lines joined by spaces."""
    blocks = re.split(r"\n\s*\n", "\n".join(lines))
    return "\n\n".join(" ".join(part.strip() for part in block.split("\n") if part.strip()) for block in blocks).strip()


def normalize_code(code: str) -> str:
    """ "l7k 2qx" → "L7K2QX": students may say or type it with spaces or in lower case."""
    return re.sub(r"[\s-]", "", code).upper()


async def translated(
    sarvam, cache_dir: Path, sections: list[LessonSection], source: str, target: str
) -> list[LessonSection]:
    """The lesson in the language the student chose (Mayura translation), paragraph by paragraph so the sections
    and paragraphs keep their shape. Cached on disk by the text and both languages: each lesson is translated once
    per language, and again only after the teacher edits it."""
    if source == target:
        return sections
    key = sha256_hex(json.dumps([source, target, [s.model_dump() for s in sections]], ensure_ascii=False))
    file = cache_dir / f"{key}.json"
    saved = await read_bytes(file)
    if saved is not None:
        try:
            return [LessonSection.model_validate(s) for s in json.loads(saved)]
        except ValueError:
            pass  # a damaged cache file: translate again
    limit = asyncio.Semaphore(4)

    async def one(text: str) -> str:
        async with limit:
            return await sarvam.translate(text, source, target)

    async def section(s: LessonSection) -> LessonSection:
        heading = await one(s.heading) if s.heading else ""
        paragraphs = await asyncio.gather(*(one(p) for p in s.text.split("\n\n")))
        return LessonSection(heading=heading, text="\n\n".join(paragraphs))

    result = list(await asyncio.gather(*(section(s) for s in sections)))
    await write_once(file, json.dumps([s.model_dump() for s in result], ensure_ascii=False).encode("utf-8"))
    return result
